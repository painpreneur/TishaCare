import { Telegraf, Markup } from "telegraf";
import type { Telegram } from "telegraf";
import { prisma, recentSlots, formatLocalTime } from "@tishacare/db";
import { openMiniAppKeyboard } from "./menu";

// Per-dose "time to take your meds" nudges. `runMedSlots` is driven by
// /api/cron/med-slots, which an external pinger hits every ~5 minutes:
//   1. creates a MedicationIntake for every dose whose time has come;
//   2. sends one bot message per slot (patient + time), buttons inline;
//   3. re-sends snoozed slots, sends at most one follow-up;
//   4. after NO_ANSWER_AFTER marks the rest `no_answer` (missing data, not a
//      missed dose) and takes the buttons away.
// Every step is idempotent, so overlapping or repeated ticks are harmless.

const MIN = 60_000;
const SEND_WINDOW = 3 * 60 * MIN; // don't start a slot older than this
const FOLLOW_UP_AFTER = 60 * MIN;
const SNOOZE = 30 * MIN;
const NO_ANSWER_AFTER = 4 * 60 * MIN;

type SlotIntake = {
  id: string;
  status: string;
  scheduledFor: Date;
  tgMessageId: number | null;
  medication: { name: string; dosage: string };
};
type SlotPatient = { telegramId: string | null; timezone: string; medReminderDiscreet: boolean };

const slotKeyboard = (firstId: string) =>
  Markup.inlineKeyboard([
    [Markup.button.callback("✅ Принял всё", `mi:a:${firstId}`)],
    [Markup.button.callback("Отметить по одному", `mi:o:${firstId}`)],
    [
      Markup.button.callback("⏰ Через 30 мин", `mi:z:${firstId}`),
      Markup.button.callback("Пропускаю", `mi:s:${firstId}`),
    ],
  ]);

function slotText(p: SlotPatient, intakes: SlotIntake[], followUp: boolean): string {
  const time = formatLocalTime(intakes[0].scheduledFor, p.timezone);
  const head = followUp ? `Напоминаю про приём в ${time} 💊` : `Пора принять препараты 💊 (приём в ${time})`;
  // Discreet mode keeps drug names out of the lock-screen preview.
  if (p.medReminderDiscreet) return head;
  const list = intakes.map((i) => `• ${i.medication.name}, ${i.medication.dosage}`).join("\n");
  return `${head}\n${list}`;
}

async function sendSlot(telegram: Telegram, p: SlotPatient, intakes: SlotIntake[], followUp: boolean) {
  if (!p.telegramId) return null;
  const msg = await telegram
    .sendMessage(p.telegramId, slotText(p, intakes, followUp), slotKeyboard(intakes[0].id))
    .catch((err) => {
      console.error("med slot send failed:", err?.description ?? err);
      return null;
    });
  return msg?.message_id ?? null;
}

async function dropKeyboard(telegram: Telegram, chatId: string | null, messageId: number | null, text?: string) {
  if (!chatId || !messageId) return;
  const call = text
    ? telegram.editMessageText(chatId, messageId, undefined, text)
    : telegram.editMessageReplyMarkup(chatId, messageId, undefined, undefined);
  await call.catch(() => {});
}

function groupBySlot<T extends { patientId: string; scheduledFor: Date }>(rows: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = `${r.patientId}|${r.scheduledFor.toISOString()}`;
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return Array.from(map.values());
}

const slotInclude = {
  medication: { select: { name: true, dosage: true } },
  patient: { select: { telegramId: true, timezone: true, medReminderDiscreet: true } },
} as const;

export async function runMedSlots(telegram: Telegram, now = new Date()) {
  const stats = { created: 0, sent: 0, snoozed: 0, followUps: 0, expired: 0 };

  // 1. Materialise due doses.
  const patients = await prisma.patient.findMany({
    where: { medReminderEnabled: true, telegramId: { not: null }, consentAt: { not: null } },
    select: {
      id: true,
      timezone: true,
      medications: {
        where: { status: "active" },
        select: { id: true, times: true, frequency: true, createdAt: true },
      },
    },
  });
  const rows: { patientId: string; medicationId: string; scheduledFor: Date }[] = [];
  for (const p of patients) {
    for (const m of p.medications) {
      for (const at of recentSlots(m, p.timezone, now)) {
        const t = at.getTime();
        if (t <= now.getTime() && t > now.getTime() - SEND_WINDOW && t >= m.createdAt.getTime()) {
          rows.push({ patientId: p.id, medicationId: m.id, scheduledFor: at });
        }
      }
    }
  }
  if (rows.length) {
    stats.created = (await prisma.medicationIntake.createMany({ data: rows, skipDuplicates: true })).count;
  }

  // 2. Send new slots. Claim first (sentAt) so an overlapping tick can't double-send.
  const unsent = await prisma.medicationIntake.findMany({
    where: {
      status: "pending",
      sentAt: null,
      scheduledFor: { gt: new Date(now.getTime() - SEND_WINDOW), lte: now },
      patient: { medReminderEnabled: true },
      medication: { status: "active" },
    },
    include: slotInclude,
    orderBy: { medication: { name: "asc" } },
  });
  for (const slot of groupBySlot(unsent)) {
    const ids = slot.map((i) => i.id);
    const claimed = await prisma.medicationIntake.updateMany({
      where: { id: { in: ids }, sentAt: null },
      data: { sentAt: now },
    });
    if (claimed.count === 0) continue;
    const messageId = await sendSlot(telegram, slot[0].patient, slot, false);
    if (messageId) {
      await prisma.medicationIntake.updateMany({ where: { id: { in: ids } }, data: { tgMessageId: messageId } });
      stats.sent++;
    }
  }

  // 3a. Snoozed slots whose 30 minutes are up. Counts as the one follow-up.
  const snoozed = await prisma.medicationIntake.findMany({
    where: { status: "pending", snoozedUntil: { lte: now } },
    include: slotInclude,
    orderBy: { medication: { name: "asc" } },
  });
  for (const slot of groupBySlot(snoozed)) {
    const ids = slot.map((i) => i.id);
    const claimed = await prisma.medicationIntake.updateMany({
      where: { id: { in: ids }, snoozedUntil: { lte: now } },
      data: { snoozedUntil: null, remindedAt: now },
    });
    if (claimed.count === 0) continue;
    const messageId = await sendSlot(telegram, slot[0].patient, slot, false);
    if (messageId) {
      await prisma.medicationIntake.updateMany({ where: { id: { in: ids } }, data: { tgMessageId: messageId } });
      stats.snoozed++;
    }
  }

  // 3b. One gentle follow-up for slots left unanswered.
  const quiet = await prisma.medicationIntake.findMany({
    where: {
      status: "pending",
      sentAt: { lte: new Date(now.getTime() - FOLLOW_UP_AFTER) },
      remindedAt: null,
      snoozedUntil: null,
      scheduledFor: { gt: new Date(now.getTime() - NO_ANSWER_AFTER) },
      patient: { medReminderEnabled: true },
      medication: { status: "active" },
    },
    include: slotInclude,
  });
  for (const slot of groupBySlot(quiet)) {
    const ids = slot.map((i) => i.id);
    const claimed = await prisma.medicationIntake.updateMany({
      where: { id: { in: ids }, remindedAt: null },
      data: { remindedAt: now },
    });
    if (claimed.count === 0) continue;
    // Only one live keyboard per slot: strip it from the first message.
    await dropKeyboard(telegram, slot[0].patient.telegramId, slot[0].tgMessageId);
    const messageId = await sendSlot(telegram, slot[0].patient, slot, true);
    if (messageId) {
      await prisma.medicationIntake.updateMany({ where: { id: { in: ids } }, data: { tgMessageId: messageId } });
      stats.followUps++;
    }
  }

  // 4. Close out old slots. Never-sent ones (reminders turned off, course
  // stopped) are just dropped: there was nothing to answer.
  const cutoff = new Date(now.getTime() - NO_ANSWER_AFTER);
  await prisma.medicationIntake.deleteMany({
    where: { status: "pending", sentAt: null, scheduledFor: { lte: cutoff } },
  });
  const stale = await prisma.medicationIntake.findMany({
    where: { status: "pending", scheduledFor: { lte: cutoff } },
    include: slotInclude,
  });
  for (const slot of groupBySlot(stale)) {
    const ids = slot.map((i) => i.id);
    const done = await prisma.medicationIntake.updateMany({
      where: { id: { in: ids }, status: "pending" },
      data: { status: "no_answer", snoozedUntil: null },
    });
    stats.expired += done.count;
    const time = formatLocalTime(slot[0].scheduledFor, slot[0].patient.timezone);
    await dropKeyboard(
      telegram,
      slot[0].patient.telegramId,
      slot[0].tgMessageId,
      `Приём в ${time} без отметки. Если принимали, это можно отметить и сейчас в приложении.`
    );
  }

  return stats;
}

// ---- Button handlers -------------------------------------------------------

const MARK: Record<string, string> = { taken: "✅", skipped: "✖️", pending: "◻️", no_answer: "◻️" };

/** All intakes of the slot `intakeId` belongs to, if it is this user's. */
async function loadSlot(intakeId: string, telegramId: string) {
  const first = await prisma.medicationIntake.findUnique({
    where: { id: intakeId },
    include: { patient: { select: { telegramId: true, timezone: true } } },
  });
  if (!first || first.patient.telegramId !== telegramId) return null;
  const intakes = await prisma.medicationIntake.findMany({
    where: { patientId: first.patientId, scheduledFor: first.scheduledFor },
    include: { medication: { select: { name: true, dosage: true } } },
    orderBy: { medication: { name: "asc" } },
  });
  return { intakes, time: formatLocalTime(first.scheduledFor, first.patient.timezone) };
}

function answer(ids: string[], status: "taken" | "skipped") {
  return prisma.medicationIntake.updateMany({
    // no_answer stays open to a late reply.
    where: { id: { in: ids }, status: { in: ["pending", "no_answer", "taken", "skipped"] } },
    data: { status, respondedAt: new Date(), source: "bot", snoozedUntil: null },
  });
}

function perDrugView(slot: { intakes: SlotIntake[]; time: string }) {
  const firstId = slot.intakes[0].id;
  const rows = slot.intakes.map((i) => [
    Markup.button.callback(`${MARK[i.status] ?? "◻️"} ${i.medication.name}`, `mi:t:${i.id}`),
    Markup.button.callback("Пропустил", `mi:x:${i.id}`),
  ]);
  rows.push([Markup.button.callback("Готово", `mi:d:${firstId}`)]);
  const text =
    `Приём в ${slot.time}. Нажмите на препарат, если приняли.\n\n` +
    slot.intakes.map((i) => `${MARK[i.status] ?? "◻️"} ${i.medication.name}, ${i.medication.dosage}`).join("\n");
  return { text, keyboard: Markup.inlineKeyboard(rows) };
}

function summary(slot: { intakes: SlotIntake[]; time: string }) {
  const taken = slot.intakes.filter((i) => i.status === "taken").length;
  const skipped = slot.intakes.filter((i) => i.status === "skipped").length;
  const total = slot.intakes.length;
  if (taken === total) return `✅ Записал: приём в ${slot.time}, всё принято.`;
  if (skipped === total) return `Записал: приём в ${slot.time} пропущен.`;
  const open = total - taken - skipped;
  return `Записал приём в ${slot.time}: принято ${taken} из ${total}${open ? `, без отметки ${open}` : ""}.`;
}

export function registerMedReminders(bot: Telegraf) {
  // Whole slot: all taken / skipped / snooze / open per-drug view / done.
  bot.action(/^mi:([aszod]):(\w+)$/, async (ctx) => {
    const [, act, id] = ctx.match;
    const slot = await loadSlot(id, String(ctx.from.id));
    if (!slot) {
      await ctx.answerCbQuery("Это напоминание уже неактуально");
      return;
    }
    const ids = slot.intakes.map((i) => i.id);

    if (act === "z") {
      await prisma.medicationIntake.updateMany({
        where: { id: { in: ids }, status: "pending" },
        data: { snoozedUntil: new Date(Date.now() + SNOOZE) },
      });
      await ctx.answerCbQuery();
      return ctx.editMessageText(`Хорошо, напомню через 30 минут ⏰`);
    }
    if (act === "o") {
      await ctx.answerCbQuery();
      const view = perDrugView(slot);
      return ctx.editMessageText(view.text, view.keyboard);
    }
    if (act === "a" || act === "s") {
      await answer(ids, act === "a" ? "taken" : "skipped");
    }
    await ctx.answerCbQuery("Записал");
    const fresh = await loadSlot(id, String(ctx.from.id));
    return ctx.editMessageText(summary(fresh ?? slot), openMiniAppKeyboard("/miniapp/medications") ?? undefined);
  });

  // One drug in the per-drug view: taken / skipped, then re-render.
  bot.action(/^mi:([tx]):(\w+)$/, async (ctx) => {
    const [, act, id] = ctx.match;
    const slot = await loadSlot(id, String(ctx.from.id));
    if (!slot) {
      await ctx.answerCbQuery("Это напоминание уже неактуально");
      return;
    }
    await answer([id], act === "t" ? "taken" : "skipped");
    await ctx.answerCbQuery();
    const fresh = await loadSlot(id, String(ctx.from.id));
    if (!fresh) return;
    if (fresh.intakes.every((i) => i.status === "taken" || i.status === "skipped")) {
      return ctx.editMessageText(summary(fresh), openMiniAppKeyboard("/miniapp/medications") ?? undefined);
    }
    const view = perDrugView(fresh);
    return ctx.editMessageText(view.text, view.keyboard);
  });

  // Legacy buttons (mr:*) from the old once-a-day nudge may still sit in chats.
  bot.action(/^mr:/, async (ctx) => {
    await ctx.answerCbQuery("Это старое напоминание. Отметить приём можно в приложении.");
    return ctx.editMessageReplyMarkup(undefined).catch(() => {});
  });
}
