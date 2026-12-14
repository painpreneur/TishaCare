import { createHash, randomBytes } from "crypto";
import {
  SLEEP_RECENT_NIGHTS,
  SLEEP_USUAL_DAYS,
  lastDates,
  nightsFrom,
  sleepSummary,
  type SleepSummary,
} from "@tishacare/bot-core/supportSleep";
import { prisma } from "@tishacare/db";
import { SAFETY_EMERGENCY_CONTACTS } from "./safetyPlan";
import {
  SUPPORT_HISTORY_DAYS,
  SUPPORT_MESSAGES_PER_DAY,
  SUPPORT_SCOPE_META,
  presetByKey,
  isSupportScope,
  normalizeAlerts,
  scopeIncludes,
  type SupportAlerts,
  type SupportScope,
} from "./supportScope";

function alertsOf(l: {
  alertNoCheckinDays: number | null;
  alertLowMood: boolean;
  alertMissedMeds: boolean;
  alertShortSleep: boolean;
}): SupportAlerts {
  return {
    noCheckinDays: l.alertNoCheckinDays,
    lowMood: l.alertLowMood,
    missedMeds: l.alertMissedMeds,
    shortSleep: l.alertShortSleep,
  };
}

function alertColumns(a: SupportAlerts) {
  return {
    alertNoCheckinDays: a.noCheckinDays,
    alertLowMood: a.lowMood,
    alertMissedMeds: a.missedMeds,
    alertShortSleep: a.shortSleep,
  };
}

// «Близкие»: a patient lets a relative or friend follow along. The patient
// creates an invite and shares a one-time bot link; the first Telegram account
// that accepts it is bound and the token is cleared. What the supporter sees is
// the link's scope (lib/supportScope.ts): "signal" (only whether the patient
// checks in), "mood" (+ mood and sleep), "extended" (+ meds taken or not, and
// the safety plan). Never notes, tags, thoughts or drug names. The filtering is
// here, on the server: the supporter API returns nothing beyond the scope.

export const SUPPORT_INVITE_TTL_HOURS = 72;
export const MAX_SUPPORT_LINKS = 10;
/** Bot /start payload prefix; the payload is limited to 64 chars [A-Za-z0-9_-]. */
export const SUPPORT_START_PREFIX = "s_";
const SIGNAL_DAYS = 7;

export class SupportLinkError extends Error {
  constructor(message: string, public httpStatus = 400) {
    super(message);
  }
}

export function hashSupportToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken() {
  // 24 bytes -> 32 base64url chars; with the prefix well under the 64-char cap.
  const token = randomBytes(24).toString("base64url");
  return {
    token,
    hash: hashSupportToken(token),
    expiresAt: new Date(Date.now() + SUPPORT_INVITE_TTL_HOURS * 60 * 60 * 1000),
  };
}

let cachedBotUsername: string | null = null;

/** The bot's @username for t.me links: env override, else asked from Telegram once. */
export async function getBotUsername(): Promise<string> {
  if (process.env.TELEGRAM_BOT_USERNAME) return process.env.TELEGRAM_BOT_USERNAME;
  if (cachedBotUsername) return cachedBotUsername;
  if (process.env.TELEGRAM_BOT_TOKEN) {
    try {
      const { bot } = await import("./bot");
      const me = await bot.telegram.getMe();
      cachedBotUsername = me.username;
      return me.username;
    } catch (e) {
      console.error("getMe failed, falling back to the production bot name:", e);
    }
  }
  return "tishacarebot";
}

export async function supportInviteUrl(token: string): Promise<string> {
  return `https://t.me/${await getBotUsername()}?start=${SUPPORT_START_PREFIX}${token}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

// ---------------------------------------------------------------- patient side

/** The patient's recent «знаки поддержки», newest first. Marks them read. */
export async function listSupportMessagesForPatient(patientId: string) {
  const messages = await prisma.supportMessage.findMany({
    where: { link: { patientId, status: { not: "revoked" } } },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { link: { select: { label: true } } },
  });
  const unread = messages.filter((m) => !m.readAt).map((m) => m.id);
  if (unread.length) {
    await prisma.supportMessage.updateMany({ where: { id: { in: unread } }, data: { readAt: new Date() } });
  }
  return messages.map((m) => ({
    id: m.id,
    from: m.link.label,
    preset: m.preset,
    createdAt: m.createdAt,
    isNew: !m.readAt,
    thanked: Boolean(m.thankedAt),
  }));
}

export async function listSupportLinks(patientId: string) {
  const links = await prisma.supportLink.findMany({
    where: { patientId, status: { not: "revoked" } },
    orderBy: { createdAt: "desc" },
  });
  const now = Date.now();
  return links.map((l) => ({
    id: l.id,
    label: l.label,
    status: l.status,
    scope: l.scope,
    supporterName: l.supporterName,
    supporterUsername: l.supporterUsername,
    inviteExpired: l.status === "invited" && (!l.inviteExpiresAt || l.inviteExpiresAt.getTime() < now),
    inviteExpiresAt: l.inviteExpiresAt,
    acceptedAt: l.acceptedAt,
    lastSeenAt: l.lastSeenAt,
    alerts: alertsOf(l),
    messagesEnabled: l.messagesEnabled,
    supportRequestedAt: l.supportRequestedAt,
  }));
}

export async function createSupportInvite(
  patientId: string,
  rawLabel: string,
  consent: boolean,
  scope: unknown = "signal",
  alerts: unknown = null
) {
  const label = rawLabel.trim().slice(0, 40);
  if (!label) throw new SupportLinkError("Напишите, кого вы приглашаете");
  if (!isSupportScope(scope)) throw new SupportLinkError("Неизвестный уровень доступа");
  if (!consent) throw new SupportLinkError("Подтвердите, что понимаете, что увидит близкий");

  const count = await prisma.supportLink.count({ where: { patientId, status: { not: "revoked" } } });
  if (count >= MAX_SUPPORT_LINKS) {
    throw new SupportLinkError(`Можно пригласить не больше ${MAX_SUPPORT_LINKS} человек`);
  }

  const t = newToken();
  const link = await prisma.supportLink.create({
    data: {
      patientId,
      label,
      scope,
      ...alertColumns(normalizeAlerts(scope, alerts)),
      inviteTokenHash: t.hash,
      inviteExpiresAt: t.expiresAt,
      consentAt: new Date(),
    },
  });
  return { id: link.id, url: await supportInviteUrl(t.token), expiresAt: t.expiresAt };
}

export type SupportPatientAction = "pause" | "resume" | "revoke" | "reissue" | "scope" | "messages" | "ask";

export async function actOnSupportLink(
  patientId: string,
  id: string,
  action: SupportPatientAction,
  opts: { scope?: unknown; consent?: boolean; alerts?: unknown; enabled?: unknown } = {}
) {
  const link = await prisma.supportLink.findFirst({ where: { id, patientId } });
  if (!link || link.status === "revoked") throw new SupportLinkError("Приглашение не найдено", 404);

  switch (action) {
    case "pause":
      if (link.status !== "active") throw new SupportLinkError("Доступ уже не активен");
      await prisma.supportLink.update({ where: { id }, data: { status: "paused" } });
      return {};
    case "resume":
      if (link.status !== "paused") throw new SupportLinkError("Доступ не приостановлен");
      await prisma.supportLink.update({ where: { id }, data: { status: "active" } });
      return {};
    case "revoke":
      await revokeSupportLink(id);
      return {};
    case "ask":
      return askForSupport(link);
    case "messages":
      await prisma.supportLink.update({ where: { id }, data: { messagesEnabled: opts.enabled === true } });
      return {};
    case "scope": {
      if (!isSupportScope(opts.scope)) throw new SupportLinkError("Неизвестный уровень доступа");
      // Widening needs the same "I understand what they will see" as the
      // invite; narrowing never does. consentAt records the latest widening.
      const widening = !scopeIncludes(link.scope, opts.scope);
      if (widening && opts.consent !== true) {
        throw new SupportLinkError("Подтвердите, что понимаете, что увидит близкий");
      }
      // Alerts are re-validated against the new scope: narrowing drops the
      // ones it no longer allows. Omitted alerts keep the current ones.
      const alerts = normalizeAlerts(opts.scope, opts.alerts === undefined ? alertsOf(link) : opts.alerts);
      await prisma.supportLink.update({
        where: { id },
        data: { scope: opts.scope, ...alertColumns(alerts), ...(widening ? { consentAt: new Date() } : {}) },
      });
      return {};
    }
    case "reissue": {
      if (link.status !== "invited") throw new SupportLinkError("Приглашение уже принято");
      const t = newToken();
      await prisma.supportLink.update({
        where: { id },
        data: { inviteTokenHash: t.hash, inviteExpiresAt: t.expiresAt },
      });
      return { url: await supportInviteUrl(t.token), expiresAt: t.expiresAt };
    }
  }
}

export async function revokeSupportLink(id: string) {
  await prisma.supportLink.update({
    where: { id },
    data: { status: "revoked", revokedAt: new Date(), inviteTokenHash: null },
  });
}

// -------------------------------------------------------------- supporter side

async function findValidInvite(token: string) {
  if (!token) return null;
  const link = await prisma.supportLink.findUnique({
    where: { inviteTokenHash: hashSupportToken(token) },
    include: { patient: { select: { name: true, telegramId: true } } },
  });
  if (!link || link.status !== "invited") return null;
  if (!link.inviteExpiresAt || link.inviteExpiresAt.getTime() < Date.now()) return null;
  return link;
}

/** What the accept screen shows before the supporter taps «Принять». */
export async function previewSupportInvite(token: string) {
  const link = await findValidInvite(token);
  if (!link) return null;
  return { patientName: firstName(link.patient.name), scope: link.scope, alerts: alertsOf(link) };
}

/**
 * Why an invite can't be opened, as far as this person goes: they already
 * accepted this very link, or they support someone and the link is just used
 * up. Lets the accept screen send them to «Мои близкие» rather than a dead end.
 */
export async function usedInviteContext(
  token: string,
  telegramId: string
): Promise<{ alreadyAccepted: boolean; supporting: boolean }> {
  const link = token
    ? await prisma.supportLink.findUnique({
        where: { inviteTokenHash: hashSupportToken(token) },
        select: { status: true, supporterTelegramId: true },
      })
    : null;
  if (link && link.supporterTelegramId === telegramId && (link.status === "active" || link.status === "paused")) {
    return { alreadyAccepted: true, supporting: true };
  }
  const supporting =
    (await prisma.supportLink.count({
      where: { supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
    })) > 0;
  return { alreadyAccepted: false, supporting };
}

export interface SupporterIdentity {
  id: string;
  name: string | null;
  username: string | null;
}

export async function acceptSupportInvite(token: string, who: SupporterIdentity) {
  const link = await findValidInvite(token);
  if (!link) {
    throw new SupportLinkError("Ссылка уже использована или устарела. Попросите прислать новую.", 410);
  }
  if (link.patient.telegramId === who.id) {
    throw new SupportLinkError("Это ваше собственное приглашение. Отправьте ссылку близкому человеку.");
  }
  const already = await prisma.supportLink.findFirst({
    where: {
      patientId: link.patientId,
      supporterTelegramId: who.id,
      status: { in: ["active", "paused"] },
    },
  });
  if (already) {
    throw new SupportLinkError("Вы уже в числе близких этого человека", 409);
  }

  // Conditional update: two taps racing on the same token, only one binds.
  const { count } = await prisma.supportLink.updateMany({
    where: { id: link.id, status: "invited", inviteTokenHash: link.inviteTokenHash },
    data: {
      status: "active",
      supporterTelegramId: who.id,
      supporterName: who.name,
      supporterUsername: who.username,
      inviteExpiresAt: null,
      acceptedAt: new Date(),
      // The hash stays: the same person reopening the bot's «Открыть
      // приглашение» is recognised and sent to «Мои близкие» instead of
      // being told the link is used up. Status "active" keeps it single-use.
    },
  });
  if (count === 0) {
    throw new SupportLinkError("Ссылка уже использована или устарела. Попросите прислать новую.", 410);
  }

  await notifyPatientOfAccept(link.patientId, link.label, link.scope, who);
  return { id: link.id, patientName: firstName(link.patient.name) };
}

/** Tells the patient who actually opened the link, with a button to «Близкие» to switch it off. */
async function notifyPatientOfAccept(
  patientId: string,
  label: string,
  scope: string,
  who: SupporterIdentity
) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { telegramId: true } });
    if (!patient?.telegramId) return;
    const { bot } = await import("./bot");
    const { openMiniAppKeyboard } = await import("@tishacare/bot-core");
    const whoLine = [who.name, who.username ? `@${who.username}` : null].filter(Boolean).join(", ");
    await bot.telegram.sendMessage(
      patient.telegramId,
      `${label} (${whoLine || "без имени в Telegram"}) принял(а) приглашение в TishaCare.\n\n` +
        `Уровень доступа «${SUPPORT_SCOPE_META[isSupportScope(scope) ? scope : "signal"].title}»: ` +
        `${SUPPORT_SCOPE_META[isSupportScope(scope) ? scope : "signal"].short}. Записи не видны.\n\n` +
        "Если это не тот человек, зайдите в приложение и отключите доступ.",
      openMiniAppKeyboard("/miniapp/people", "Открыть «Близкие»")
    );
  } catch (e) {
    console.error("support accept notification failed:", e);
  }
}

function dayKey(d: Date, timeZone: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last `n` calendar days in the patient's zone, oldest first, today last. */
function lastDays(n: number, now: Date, tz: string): string[] {
  return Array.from({ length: n }, (_, i) => dayKey(new Date(now.getTime() - (n - 1 - i) * DAY_MS), tz));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface SupportHistoryDay {
  date: string;
  /** Mean of the day's check-ins, -2..+2; null without a check-in. */
  mood: number | null;
  moodMin: number | null;
  moodMax: number | null;
  sleepHours: number | null;
  /** "yes" | "partial" | "no" | null; only at the extended scope. */
  meds: string | null;
}

export interface SupportedPerson {
  id: string;
  patientName: string;
  status: "active" | "paused";
  scope: SupportScope;
  /** Null when paused: no data at all is shown then. */
  signal: {
    checkedInToday: boolean;
    lastCheckInAt: string | null;
    /** Oldest first, today last: did the patient check in on that day. */
    days: { date: string; checkedIn: boolean }[];
  } | null;
  /** "mood" and above: recent nights against this person's usual sleep. */
  sleep: SleepSummary | null;
  /** "mood" and above: the last SUPPORT_HISTORY_DAYS days. */
  history: SupportHistoryDay[] | null;
  /** "extended": whether any meds data exists, so an empty row can be hidden. */
  hasMeds: boolean;
  /** «Знаки поддержки» this supporter can send; null when they can't (paused, or turned off). */
  messages: {
    sentToday: number;
    limit: number;
    recent: { preset: string; createdAt: string; thanked: boolean }[];
  } | null;
  /** Which bot messages this supporter gets; the patient chose them. */
  alerts: SupportAlerts;
  /** "extended": the patient's own safety plan, null if not filled. */
  safetyPlan: { warningSigns: string | null; copingSteps: string | null; contacts: string | null } | null;
}

/** Everyone this Telegram user supports, each at its scope. Marks them seen. */
/**
 * Just who this person supports, for the «Вы поддерживаете» card in the
 * patient's own app. Unlike listSupportedPeople it reads no patient data and
 * does not count as the supporter looking in (lastSeenAt stays).
 */
export async function listSupportedNames(
  telegramId: string
): Promise<{ id: string; patientName: string; paused: boolean }[]> {
  const links = await prisma.supportLink.findMany({
    where: { supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
    orderBy: { acceptedAt: "asc" },
    select: { id: true, status: true, patient: { select: { name: true } } },
  });
  return links.map((l) => ({ id: l.id, patientName: firstName(l.patient.name), paused: l.status === "paused" }));
}

export async function listSupportedPeople(telegramId: string): Promise<SupportedPerson[]> {
  const links = await prisma.supportLink.findMany({
    where: { supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
    orderBy: { acceptedAt: "asc" },
    include: { patient: { select: { name: true, timezone: true } } },
  });
  if (links.length === 0) return [];

  await prisma.supportLink.updateMany({
    where: { id: { in: links.map((l) => l.id) } },
    data: { lastSeenAt: new Date() },
  });

  return Promise.all(links.map((l) => buildSupportedPerson(l)));
}

async function buildSupportedPerson(l: {
  id: string;
  patientId: string;
  status: string;
  scope: string;
  alertNoCheckinDays: number | null;
  alertLowMood: boolean;
  alertMissedMeds: boolean;
  alertShortSleep: boolean;
  messagesEnabled: boolean;
  patient: { name: string; timezone: string };
}): Promise<SupportedPerson> {
  const scope: SupportScope = isSupportScope(l.scope) ? l.scope : "signal";
  const base = {
    id: l.id,
    patientName: firstName(l.patient.name),
    scope,
    alerts: normalizeAlerts(scope, alertsOf(l)),
    messages: null,
    history: null,
    sleep: null,
    hasMeds: false,
    safetyPlan: null,
  };
  if (l.status === "paused") return { ...base, status: "paused", signal: null };

  const tz = l.patient.timezone;
  const now = new Date();
  const messages = l.messagesEnabled ? await supporterMessages(l.id, now) : null;
  const showMood = scopeIncludes(scope, "mood");
  const showExtended = scopeIncludes(scope, "extended");
  // Sleep needs a month behind the recent nights to know what's usual.
  const sleepDays = SLEEP_USUAL_DAYS + SLEEP_RECENT_NIGHTS;
  const windowDays = showMood ? Math.max(SUPPORT_HISTORY_DAYS, SIGNAL_DAYS, sleepDays) : SIGNAL_DAYS;
  const since = new Date(now.getTime() - (windowDays + 1) * DAY_MS);

  // Select only the columns the scope allows: notes and tags are never read.
  const [recent, last, sleep, intakes, plan] = await Promise.all([
    prisma.checkIn.findMany({
      where: { patientId: l.patientId, date: { gte: since } },
      select: { date: true, mood: showMood, sleepHours: showMood, medsStatus: showExtended },
      orderBy: { date: "asc" },
    }),
    prisma.checkIn.findFirst({
      where: { patientId: l.patientId },
      orderBy: { date: "desc" },
      select: { date: true },
    }),
    showMood
      ? prisma.sleepEntry.findMany({
          where: { patientId: l.patientId, date: { gte: since } },
          select: { date: true, hours: true },
        })
      : Promise.resolve([]),
    showExtended
      ? prisma.medicationIntake.findMany({
          where: { patientId: l.patientId, scheduledFor: { gte: since, lte: now } },
          select: { scheduledFor: true, status: true },
        })
      : Promise.resolve([]),
    showExtended
      ? prisma.safetyPlan.findUnique({
          where: { patientId: l.patientId },
          select: { warningSigns: true, copingSteps: true, contacts: true },
        })
      : Promise.resolve(null),
  ]);

  const marked = new Set(recent.map((c) => dayKey(c.date, tz)));
  const days = lastDays(SIGNAL_DAYS, now, tz).map((date) => ({ date, checkedIn: marked.has(date) }));
  const signal = {
    checkedInToday: days[days.length - 1].checkedIn,
    lastCheckInAt: last?.date.toISOString() ?? null,
    days,
  };

  if (!showMood) return { ...base, status: "active", signal, messages };

  const byDay = new Map<string, typeof recent>();
  for (const c of recent) {
    const k = dayKey(c.date, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), c]);
  }
  // One sleep source for the chart and the summary (diary over check-in).
  const nights = nightsFrom(
    lastDates(sleepDays, now, tz),
    recent.map((c) => ({ date: c.date, sleepHours: c.sleepHours ?? null })),
    sleep,
    tz
  );
  const nightHours = new Map(nights.map((n) => [n.date, n.hours]));
  const doses = new Map<string, { taken: number; skipped: number }>();
  for (const i of intakes) {
    if (i.status !== "taken" && i.status !== "skipped") continue; // unanswered = no data
    const k = dayKey(i.scheduledFor, tz);
    const d = doses.get(k) ?? { taken: 0, skipped: 0 };
    d[i.status] += 1;
    doses.set(k, d);
  }

  const history: SupportHistoryDay[] = lastDays(SUPPORT_HISTORY_DAYS, now, tz).map((date) => {
    const rows = byDay.get(date) ?? [];
    const moods = rows.map((r) => r.mood).filter((m): m is number => typeof m === "number");
    let meds: string | null = null;
    if (showExtended) {
      const d = doses.get(date);
      if (d) meds = d.skipped === 0 ? "yes" : d.taken === 0 ? "no" : "partial";
      else meds = [...rows].reverse().find((r) => r.medsStatus)?.medsStatus ?? null;
    }
    return {
      date,
      mood: moods.length ? round1(moods.reduce((a, b) => a + b, 0) / moods.length) : null,
      moodMin: moods.length ? Math.min(...moods) : null,
      moodMax: moods.length ? Math.max(...moods) : null,
      sleepHours: nightHours.get(date) ?? null,
      meds,
    };
  });

  const planFilled = plan && (plan.warningSigns || plan.copingSteps || plan.contacts);
  return {
    ...base,
    status: "active",
    signal,
    messages,
    history,
    sleep: sleepSummary(nights),
    hasMeds: showExtended && (intakes.length > 0 || history.some((h) => h.meds != null)),
    safetyPlan: showExtended && planFilled ? plan : null,
  };
}

async function supporterMessages(linkId: string, now: Date) {
  const [sentToday, recent] = await Promise.all([
    prisma.supportMessage.count({ where: { linkId, createdAt: { gte: new Date(now.getTime() - DAY_MS) } } }),
    prisma.supportMessage.findMany({ where: { linkId }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  return {
    sentToday,
    limit: SUPPORT_MESSAGES_PER_DAY,
    recent: recent.map((m) => ({ preset: m.preset, createdAt: m.createdAt.toISOString(), thanked: Boolean(m.thankedAt) })),
  };
}

/**
 * A supporter sends a «знак поддержки». Only a ready-made phrase, only on an
 * active link the patient hasn't muted, at most SUPPORT_MESSAGES_PER_DAY a day.
 * The patient gets it in the bot with a «Спасибо» button.
 */
export async function sendSupportMessage(telegramId: string, linkId: string, presetKey: string) {
  const preset = presetByKey(presetKey);
  if (!preset) throw new SupportLinkError("Неизвестная фраза");
  const link = await prisma.supportLink.findFirst({
    where: { id: linkId, supporterTelegramId: telegramId, status: "active" },
    include: { patient: { select: { telegramId: true } } },
  });
  if (!link) throw new SupportLinkError("Не найдено", 404);
  if (!link.messagesEnabled) throw new SupportLinkError("Сейчас сообщения не принимаются", 403);

  const sentToday = await prisma.supportMessage.count({
    where: { linkId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
  });
  if (sentToday >= SUPPORT_MESSAGES_PER_DAY) {
    throw new SupportLinkError("На сегодня достаточно, этого уже много значит. Завтра можно снова.", 429);
  }

  const message = await prisma.supportMessage.create({ data: { linkId, preset: preset.key } });

  if (process.env.TELEGRAM_BOT_TOKEN && link.patient.telegramId) {
    try {
      const { bot } = await import("./bot");
      const { Markup } = await import("telegraf");
      await bot.telegram.sendMessage(
        link.patient.telegramId,
        `${preset.emoji} ${link.label}: «${preset.text}»`,
        Markup.inlineKeyboard([Markup.button.callback("❤️ Спасибо", `sm:thx:${message.id}`)])
      );
    } catch (e) {
      // The message is saved and shows on «Близкие»; a failed push is not an error.
      console.error("support message push failed:", e);
    }
  }
  return { id: message.id };
}

/** One «Попросить о поддержке» per person per this many minutes. */
export const SUPPORT_ASK_COOLDOWN_MIN = 30;

/**
 * «Попросить о поддержке» from the safety plan: the patient, in a hard moment,
 * asks one close person to reach out. Works at any scope (the patient chose to
 * share this, right now) and on a paused link too; never on an unaccepted one.
 * The message carries the emergency numbers: the supporter may be the first to
 * learn that things are bad.
 */
async function askForSupport(link: {
  id: string;
  patientId: string;
  status: string;
  supporterTelegramId: string | null;
  supportRequestedAt: Date | null;
}) {
  if ((link.status !== "active" && link.status !== "paused") || !link.supporterTelegramId) {
    throw new SupportLinkError("Этот человек ещё не принял приглашение");
  }
  const cooldown = SUPPORT_ASK_COOLDOWN_MIN * 60 * 1000;
  if (link.supportRequestedAt && Date.now() - link.supportRequestedAt.getTime() < cooldown) {
    throw new SupportLinkError("Сообщение уже отправлено. Если ответа нет, позвоните или напишите сами.", 429);
  }
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new SupportLinkError("Бот сейчас недоступен", 503);

  const patient = await prisma.patient.findUniqueOrThrow({ where: { id: link.patientId }, select: { name: true } });
  const name = firstName(patient.name);
  const numbers = SAFETY_EMERGENCY_CONTACTS.map((c) => `${c.label}: ${c.value}`).join("\n");
  try {
    const { bot } = await import("./bot");
    await bot.telegram.sendMessage(
      link.supporterTelegramId,
      `${name} просит поддержки прямо сейчас.\n\n` +
        "Напишите или позвоните. Не нужно ничего решать или советовать, достаточно побыть рядом и выслушать.\n\n" +
        `Если вы боитесь за жизнь человека, не ждите:\n${numbers}`
    );
  } catch (e) {
    console.error("support ask failed:", e);
    throw new SupportLinkError("Не получилось отправить. Позвоните или напишите этому человеку сами.", 502);
  }
  await prisma.supportLink.update({ where: { id: link.id }, data: { supportRequestedAt: new Date() } });
  return {};
}

/** The patient's own switch: may their doctors see the «Близкие» panel. */
export async function setShareSupportersWithDoctor(patientId: string, share: boolean) {
  await prisma.patient.update({ where: { id: patientId }, data: { shareSupportersWithDoctor: share } });
}

/**
 * What a doctor sees, only when the patient turned sharing on: the patient's
 * own label for each person, the level, since when, which alerts are on, and
 * the last «Попросить о поддержке». Never the supporter's Telegram identity.
 */
export async function supportersForDoctor(patientId: string) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      shareSupportersWithDoctor: true,
      supportLinks: {
        where: { status: { in: ["active", "paused"] } },
        orderBy: { acceptedAt: "asc" },
        select: {
          id: true,
          label: true,
          status: true,
          scope: true,
          acceptedAt: true,
          supportRequestedAt: true,
          alertNoCheckinDays: true,
          alertLowMood: true,
          alertMissedMeds: true,
          alertShortSleep: true,
        },
      },
    },
  });
  if (!patient?.shareSupportersWithDoctor) return null;
  return patient.supportLinks.map((l) => {
    const scope: SupportScope = isSupportScope(l.scope) ? l.scope : "signal";
    return {
      id: l.id,
      label: l.label,
      paused: l.status === "paused",
      scopeTitle: SUPPORT_SCOPE_META[scope].title,
      since: l.acceptedAt,
      alerts: normalizeAlerts(scope, alertsOf(l)),
      supportRequestedAt: l.supportRequestedAt,
    };
  });
}

/** The supporter stops following someone themselves. */
export async function leaveSupportLink(telegramId: string, id: string) {
  const link = await prisma.supportLink.findFirst({
    where: { id, supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
  });
  if (!link) throw new SupportLinkError("Не найдено", 404);
  await revokeSupportLink(id);
}
