import { Telegraf, Markup } from "telegraf";
import type { Telegram } from "telegraf";
import {
  prisma,
  recentSlots,
  formatLocalTime,
  localToday,
  addDays,
  atLocalTime,
  formatDay,
  DEPOT_NOTICE_TIME,
  DEPOT_CHECK_TIME,
  Prisma,
  readSteps,
  parseDay,
  titrationWatchActive,
  syncTitrationDoses,
} from "@tishacare/db";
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
  medication: { name: string; dosage: string; titrationSteps: Prisma.JsonValue };
};
type SlotPatient = { telegramId: string | null; timezone: string; medReminderDiscreet: boolean };

// While a dose is being titrated the slot also offers "rash appeared": for
// lamotrigine and the like that is the sign the doctor must hear about today.
const slotKeyboard = (firstId: string, titrating = false) =>
  Markup.inlineKeyboard([
    [Markup.button.callback("✅ Принял всё", `mi:a:${firstId}`)],
    [Markup.button.callback("Отметить по одному", `mi:o:${firstId}`)],
    [
      Markup.button.callback("⏰ Через 30 мин", `mi:z:${firstId}`),
      Markup.button.callback("Пропускаю", `mi:s:${firstId}`),
    ],
    ...(titrating ? [[Markup.button.callback("⚠️ Появилась сыпь", `mi:r:${firstId}`)]] : []),
  ]);

const isTitrating = (intakes: SlotIntake[]) =>
  intakes.some((i) => {
    const steps = readSteps(i.medication.titrationSteps);
    return steps != null && titrationWatchActive(steps, localToday("UTC", i.scheduledFor));
  });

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
    .sendMessage(p.telegramId, slotText(p, intakes, followUp), slotKeyboard(intakes[0].id, isTitrating(intakes)))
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
  medication: { select: { name: true, dosage: true, titrationSteps: true } },
  patient: { select: { telegramId: true, timezone: true, medReminderDiscreet: true } },
} as const;

const TITRATION_NOTICE_TIME = "19:00";

/**
 * Dose titration: switch courses to the step whose date has come, and the
 * evening before a new step tell the patient the new dose. Runs from the
 * 5-minute med-slots tick and from the daily cron (so doses switch even
 * without the pinger).
 */
export async function runTitration(telegram: Telegram, now = new Date()) {
  const switched = await syncTitrationDoses(prisma, {}, now);
  let notices = 0;
  const meds = await prisma.medication.findMany({
    where: {
      status: "active",
      form: "oral",
      titrationSteps: { not: Prisma.DbNull },
      patient: { telegramId: { not: null }, consentAt: { not: null } },
    },
    include: { patient: { select: { telegramId: true, timezone: true, medReminderDiscreet: true } } },
  });
  for (const m of meds) {
    const steps = readSteps(m.titrationSteps);
    if (!steps) continue;
    const p = m.patient;
    const today = localToday(p.timezone, now);
    const tomorrow = addDays(today, 1);
    const idx = steps.findIndex((s) => parseDay(s.from)?.getTime() === tomorrow.getTime());
    if (idx <= 0) continue; // the first step is announced at prescription
    if (now < atLocalTime(today, TITRATION_NOTICE_TIME, p.timezone)) continue;
    if (m.titrationNoticeFor?.getTime() === tomorrow.getTime()) continue;
    const claimed = await prisma.medication.updateMany({
      where: { id: m.id, OR: [{ titrationNoticeFor: null }, { titrationNoticeFor: { not: tomorrow } }] },
      data: { titrationNoticeFor: tomorrow },
    });
    if (claimed.count === 0 || !p.telegramId) continue;
    const s = steps[idx];
    const text = p.medReminderDiscreet
      ? "С завтра по плану врача меняется доза одного из препаратов. Подробности в приложении, раздел «Медикаменты»."
      : `С завтра по плану врача новая доза: ${m.name}, ${s.dosage}, ${s.frequency} раз/день. Напоминания пойдут уже с ней.`;
    await telegram.sendMessage(p.telegramId, text).catch(() => {});
    notices++;
  }
  return { switched, notices };
}

export async function runMedSlots(telegram: Telegram, now = new Date()) {
  const stats = {
    created: 0,
    sent: 0,
    snoozed: 0,
    followUps: 0,
    expired: 0,
    depot: { notices: 0, checks: 0, expired: 0 },
    titration: { switched: 0, notices: 0 },
  };

  // 0. Doses of titrated courses follow today's step before slots are built.
  stats.titration = await runTitration(telegram, now);

  // 1. Materialise due doses.
  const patients = await prisma.patient.findMany({
    where: { medReminderEnabled: true, telegramId: { not: null }, consentAt: { not: null } },
    select: {
      id: true,
      timezone: true,
      medications: {
        where: { status: "active", form: "oral" },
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
      medication: { status: "active", form: "oral" },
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
    where: { status: "pending", snoozedUntil: { lte: now }, medication: { form: "oral" } },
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
      medication: { status: "active", form: "oral" },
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
    where: { status: "pending", sentAt: null, scheduledFor: { lte: cutoff }, medication: { form: "oral" } },
  });
  const stale = await prisma.medicationIntake.findMany({
    where: { status: "pending", scheduledFor: { lte: cutoff }, medication: { form: "oral" } },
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

  stats.depot = await runDepot(telegram, now);
  return stats;
}

// ---- Depot injections ------------------------------------------------------
// No daily nudges. The evening before nextDoseOn: a heads-up (no buttons). On
// the day from DEPOT_CHECK_TIME: one "done?" question. Unanswered for
// DEPOT_NO_ANSWER_AFTER: no_answer, and the course shows as overdue until the
// injection is marked.

const DEPOT_SEND_WINDOW = 36 * 60 * MIN;
const DEPOT_NO_ANSWER_AFTER = 36 * 60 * MIN;

const depotKeyboard = (id: string) =>
  Markup.inlineKeyboard([
    [Markup.button.callback("💉 Сделан", `mi:dt:${id}`)],
    [Markup.button.callback("Перенесли", `mi:dm:${id}`), Markup.button.callback("Не сделан", `mi:dx:${id}`)],
  ]);

async function runDepot(telegram: Telegram, now: Date) {
  const out = { notices: 0, checks: 0, expired: 0 };
  const meds = await prisma.medication.findMany({
    where: {
      status: "active",
      form: "depot",
      nextDoseOn: { not: null },
      patient: { medReminderEnabled: true, telegramId: { not: null }, consentAt: { not: null } },
    },
    include: { patient: { select: { id: true, telegramId: true, timezone: true, medReminderDiscreet: true } } },
  });

  for (const m of meds) {
    const p = m.patient;
    const due = m.nextDoseOn as Date;
    const today = localToday(p.timezone, now);
    const label = p.medReminderDiscreet ? "" : `: ${m.name}, ${m.dosage}`;

    // Evening-before heads-up, once per date.
    const noticeAt = atLocalTime(addDays(due, -1), DEPOT_NOTICE_TIME, p.timezone);
    if (
      due.getTime() === addDays(today, 1).getTime() &&
      now >= noticeAt &&
      m.depotNoticeFor?.getTime() !== due.getTime()
    ) {
      const claimed = await prisma.medication.updateMany({
        where: { id: m.id, OR: [{ depotNoticeFor: null }, { depotNoticeFor: { not: due } }] },
        data: { depotNoticeFor: due },
      });
      if (claimed.count > 0 && p.telegramId) {
        await telegram
          .sendMessage(p.telegramId, `Завтра по плану укол 💉${label}. Не забудьте про запись.`)
          .catch(() => {});
        out.notices++;
      }
    }

    // On the day: the "done?" question.
    const checkAt = atLocalTime(due, DEPOT_CHECK_TIME, p.timezone);
    if (now >= checkAt && now.getTime() - checkAt.getTime() < DEPOT_SEND_WINDOW) {
      await prisma.medicationIntake.createMany({
        data: [{ patientId: p.id, medicationId: m.id, scheduledFor: checkAt }],
        skipDuplicates: true,
      });
      const intake = await prisma.medicationIntake.findUnique({
        where: { medicationId_scheduledFor: { medicationId: m.id, scheduledFor: checkAt } },
      });
      if (intake && intake.status === "pending" && !intake.sentAt) {
        const claimed = await prisma.medicationIntake.updateMany({
          where: { id: intake.id, sentAt: null },
          data: { sentAt: now },
        });
        if (claimed.count > 0 && p.telegramId) {
          const msg = await telegram
            .sendMessage(p.telegramId, `Сегодня по плану укол 💉${label}. Сделали?`, depotKeyboard(intake.id))
            .catch(() => null);
          if (msg) {
            await prisma.medicationIntake.update({ where: { id: intake.id }, data: { tgMessageId: msg.message_id } });
            out.checks++;
          }
        }
      }
    }
  }

  // Close unanswered day-of questions.
  const stale = await prisma.medicationIntake.findMany({
    where: {
      status: "pending",
      medication: { form: "depot" },
      scheduledFor: { lte: new Date(now.getTime() - DEPOT_NO_ANSWER_AFTER) },
    },
    include: { patient: { select: { telegramId: true } } },
  });
  for (const i of stale) {
    await prisma.medicationIntake.update({ where: { id: i.id }, data: { status: "no_answer" } });
    out.expired++;
    await dropKeyboard(
      telegram,
      i.patient.telegramId,
      i.tgMessageId,
      "Укол без отметки. Когда сделаете, отметьте в приложении."
    );
  }
  return out;
}

/** Marks a depot injection done today and moves nextDoseOn one interval on. */
export async function markDepotDone(intakeId: string, source: "bot" | "miniapp") {
  const intake = await prisma.medicationIntake.update({
    where: { id: intakeId },
    data: { status: "taken", respondedAt: new Date(), source },
    include: { medication: true, patient: { select: { timezone: true } } },
  });
  const m = intake.medication;
  const next = m.intervalDays ? addDays(localToday(intake.patient.timezone), m.intervalDays) : null;
  if (next) {
    await prisma.medication.update({ where: { id: m.id }, data: { nextDoseOn: next, depotNoticeFor: null } });
  }
  return next;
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
    where: { patientId: first.patientId, scheduledFor: first.scheduledFor, medication: { form: "oral" } },
    include: { medication: { select: { name: true, dosage: true, titrationSteps: true } } },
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
  // "Появилась сыпь" during titration: a report on each titrated course in the
  // slot (it lands in the doctor's triage), and a plain "contact your doctor".
  bot.action(/^mi:r:(\w+)$/, async (ctx) => {
    const slot = await loadSlot(ctx.match[1], String(ctx.from.id));
    if (!slot) return ctx.answerCbQuery("Не нашёл этот приём");
    const meds = await prisma.medication.findMany({
      where: {
        id: { in: slot.intakes.map((i) => i.medicationId) },
        titrationSteps: { not: Prisma.DbNull },
      },
      select: { id: true, patientId: true },
    });
    await prisma.medicationReport.createMany({
      data: meds.map((m) => ({
        medicationId: m.id,
        patientId: m.patientId,
        sideEffectTags: "rash",
        note: "Отмечено в боте во время титрации",
      })),
    });
    await ctx.answerCbQuery("Записал");
    return ctx.reply(
      "Записал, врач увидит это у себя. Сыпь при повышении дозы важно показать врачу: свяжитесь с ним сегодня. " +
        "Если сыпь быстро распространяется, поднялась температура или появились язвочки во рту или на губах, " +
        "не ждите и обратитесь за неотложной помощью (103)."
    );
  });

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

  // Depot: done / skipped / moved (+k days).
  bot.action(/^mi:d([txm]):(\w+)(?::(\d+))?$/, async (ctx) => {
    const [, act, id] = ctx.match;
    const intake = await prisma.medicationIntake.findUnique({
      where: { id },
      include: { patient: { select: { telegramId: true, timezone: true } }, medication: true },
    });
    if (!intake || intake.patient.telegramId !== String(ctx.from.id) || intake.medication.form !== "depot") {
      await ctx.answerCbQuery("Это напоминание уже неактуально");
      return;
    }
    const open = openMiniAppKeyboard("/miniapp/medications") ?? undefined;
    if (act === "t") {
      const next = await markDepotDone(id, "bot");
      await ctx.answerCbQuery("Записал");
      return ctx.editMessageText(
        `💉 Записал: укол сделан.${next ? ` Следующий по плану ${formatDay(next)}, напомню накануне.` : ""}`,
        open
      );
    }
    if (act === "x") {
      await prisma.medicationIntake.update({
        where: { id },
        data: { status: "skipped", respondedAt: new Date(), source: "bot" },
      });
      await ctx.answerCbQuery("Записал");
      return ctx.editMessageText("Записал: укол пока не сделан. Когда сделаете, отметьте в приложении.", open);
    }
    // "Перенесли": pick how far.
    await ctx.answerCbQuery();
    return ctx.editMessageText(
      "На когда перенесли укол?",
      Markup.inlineKeyboard([
        [1, 2, 3, 7].map((k) => Markup.button.callback(k === 1 ? "Завтра" : `+${k} дн.`, `mi:dp:${id}:${k}`)),
      ])
    );
  });

  bot.action(/^mi:dp:(\w+):(\d+)$/, async (ctx) => {
    const [, id, k] = ctx.match;
    const intake = await prisma.medicationIntake.findUnique({
      where: { id },
      include: { patient: { select: { telegramId: true, timezone: true } } },
    });
    if (!intake || intake.patient.telegramId !== String(ctx.from.id) || intake.status === "taken") {
      await ctx.answerCbQuery("Это напоминание уже неактуально");
      return;
    }
    const next = addDays(localToday(intake.patient.timezone), Math.min(30, Number(k)));
    await prisma.$transaction([
      prisma.medication.update({
        where: { id: intake.medicationId },
        data: { nextDoseOn: next, depotNoticeFor: null },
      }),
      // A moved injection was not due that day: no record of a "miss".
      prisma.medicationIntake.delete({ where: { id } }),
    ]);
    await ctx.answerCbQuery("Перенёс");
    return ctx.editMessageText(`Перенёс укол на ${formatDay(next)}. Напомню накануне.`);
  });

  // Legacy buttons (mr:*) from the old once-a-day nudge may still sit in chats.
  bot.action(/^mr:/, async (ctx) => {
    await ctx.answerCbQuery("Это старое напоминание. Отметить приём можно в приложении.");
    return ctx.editMessageReplyMarkup(undefined).catch(() => {});
  });
}
