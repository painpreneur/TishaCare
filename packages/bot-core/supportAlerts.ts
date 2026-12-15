import type { Telegram } from "telegraf";
import { prisma } from "@tishacare/db";
import { openMiniAppKeyboard } from "./menu";
import {
  SLEEP_SHORT_RUN,
  SLEEP_USUAL_DAYS,
  formatHours,
  lastDates,
  nightsFrom,
  shortSleepRun,
  usualHours,
} from "./supportSleep";

// «Близкие», stage 3: bot messages to a supporter when something may be off.
// Every alert is opt-in by the patient per link (SupportLink.alert*), and each
// fires once per episode: an episode is a gap without check-ins, or a run of
// low-mood / mostly-missed-meds days. The *SentAt field marks the episode it was sent
// for; a new message goes out only when a new episode starts.
//
// The wording never blames and never reports content (no notes, no drug names):
// it says what the patient agreed to share and suggests a warm, low-pressure
// contact. Runs from the daily cron (/api/cron/reminders, 20:00 Moscow).
//
// Short sleep (2 nights well under this person's usual) shares its numbers
// with the supporter's chart through supportSleep.ts.
//
// Scope gates mirror apps/web/lib/supportScope.ts: low mood needs "mood" or
// above, missed meds needs "extended". The check is repeated here so a link
// narrowed after the alert was turned on never leaks.

const DAY = 24 * 60 * 60 * 1000;
const SCOPE_ORDER = ["signal", "mood", "extended"];
const scopeAtLeast = (scope: string, level: string) => SCOPE_ORDER.indexOf(scope) >= SCOPE_ORDER.indexOf(level);

/** Allowed values for alertNoCheckinDays. */
export const SUPPORT_ALERT_GAP_DAYS = [2, 3, 5];
/** Consecutive days that make a low-mood or missed-meds run. */
export const SUPPORT_ALERT_RUN_DAYS = 3;
/** A day's mean mood at or below this counts as low (scale -2..+2). */
export const SUPPORT_LOW_MOOD_MAX = -1;

export function dayKeyIn(d: Date, timeZone: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The previous `n` calendar days in `tz`, newest first, ending yesterday when `skipToday`. */
function recentDays(now: Date, tz: string, n: number, skipToday: boolean): string[] {
  const start = skipToday ? 1 : 0;
  return Array.from({ length: n }, (_, i) => dayKeyIn(new Date(now.getTime() - (start + i) * DAY), tz));
}

// ------------------------------------------------------------ pure conditions

/**
 * No check-in for `gapDays`: returns the episode marker (the last check-in
 * time) when an alert is due, else null. Never fires for a patient who has
 * never checked in: there is no rhythm to break yet.
 */
export function noCheckinEpisode(
  lastCheckIn: Date | null,
  gapDays: number,
  sentAt: Date | null,
  now: Date
): Date | null {
  if (!lastCheckIn) return null;
  if (now.getTime() - lastCheckIn.getTime() < gapDays * DAY) return null;
  if (sentAt && sentAt >= lastCheckIn) return null; // already told about this gap
  return lastCheckIn;
}

/**
 * Low mood on each of the last SUPPORT_ALERT_RUN_DAYS calendar days (today
 * included: the cron runs in the evening). Every day of the run needs a
 * check-in; a day without one breaks it, so silence is never read as low.
 * Returns the episode marker when due.
 */
export function lowMoodEpisode(
  checkIns: { date: Date; mood: number }[],
  tz: string,
  sentAt: Date | null,
  now: Date
): Date | null {
  const byDay = new Map<string, number[]>();
  for (const c of checkIns) {
    const k = dayKeyIn(c.date, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), c.mood]);
  }
  const days = recentDays(now, tz, SUPPORT_ALERT_RUN_DAYS, false);
  for (const d of days) {
    const moods = byDay.get(d);
    if (!moods?.length) return null;
    if (moods.reduce((a, b) => a + b, 0) / moods.length > SUPPORT_LOW_MOOD_MAX) return null;
  }
  return runDue(days, sentAt);
}

/**
 * Most of the day's doses skipped on each of the last SUPPORT_ALERT_RUN_DAYS
 * days, ending yesterday (today's doses may still be ahead). A day counts when
 * at least half of its answered doses were skipped: one evening dose missed
 * out of three is forgetfulness, not "days without meds", and must not worry a
 * relative. Per-dose intakes are the source; without them, the check-in's "no"
 * (a "partial" answer says nothing about how much). Unanswered doses are
 * missing data, never a miss. Days are the patient's own calendar days.
 */
export function missedMedsEpisode(
  intakes: { scheduledFor: Date; status: string }[],
  checkIns: { date: Date; medsStatus: string | null }[],
  tz: string,
  sentAt: Date | null,
  now: Date
): Date | null {
  const byDay = new Map<string, { taken: number; skipped: number }>();
  for (const i of intakes) {
    if (i.status !== "taken" && i.status !== "skipped") continue;
    const k = dayKeyIn(i.scheduledFor, tz);
    const d = byDay.get(k) ?? { taken: 0, skipped: 0 };
    if (i.status === "taken") d.taken++;
    else d.skipped++;
    byDay.set(k, d);
  }
  const missed = new Set<string>();
  for (const [k, d] of byDay) if (d.skipped > 0 && d.skipped >= d.taken) missed.add(k);
  for (const c of checkIns) {
    const k = dayKeyIn(c.date, tz);
    if (!byDay.has(k) && c.medsStatus === "no") missed.add(k);
  }
  const days = recentDays(now, tz, SUPPORT_ALERT_RUN_DAYS, true);
  if (!days.every((d) => missed.has(d))) return null;
  return runDue(days, sentAt);
}

/**
 * Whether a run of days (newest first) still needs a message. Due when nothing
 * was sent since the run's oldest day began. A run that keeps going re-alerts
 * at most every SUPPORT_ALERT_RUN_DAYS days, which reads as "still going", not
 * as spam. Returns the marker moment, or null.
 */
function runDue(daysNewestFirst: string[], sentAt: Date | null): Date | null {
  const oldest = daysNewestFirst[daysNewestFirst.length - 1];
  // Noon UTC the day before: earlier than any local moment of `oldest` in any zone.
  const start = new Date(new Date(`${oldest}T00:00:00Z`).getTime() - DAY / 2);
  if (sentAt && sentAt >= start) return null;
  return start;
}

/**
 * Sleep far under usual on each of the last SLEEP_SHORT_RUN nights (ending
 * this morning). Same "usual" as the supporter's chart. Returns the marker
 * when due, plus the numbers for the message.
 */
export function shortSleepEpisode(
  nights: { date: string; hours: number | null }[],
  sentAt: Date | null
): { marker: Date; recent: number; usual: number } | null {
  const run = shortSleepRun(nights);
  if (!run) return null;
  const marker = runDue([...run].reverse(), sentAt);
  if (!marker) return null;
  const tail = nights.slice(-SLEEP_SHORT_RUN);
  const recent = tail.reduce((a, n) => a + (n.hours ?? 0), 0) / tail.length;
  const usual = usualHours(nights.slice(0, -SLEEP_SHORT_RUN))!;
  return { marker, recent, usual };
}

// --------------------------------------------------------------- copy

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function noCheckinText(name: string, days: number): string {
  return (
    `${name}: нет отметок ${days} ${plural(days, "день", "дня", "дней")}.\n\n` +
    "Это не обязательно значит, что что-то случилось. Можно просто написать пару тёплых слов, без вопросов про отметки."
  );
}

export function lowMoodText(name: string): string {
  return (
    `${name}: несколько дней подряд сниженное настроение.\n\n` +
    "Возможно, сейчас непростой период. Спросите, как дела, и предложите помощь, без давления и советов «взять себя в руки»."
  );
}

export function missedMedsText(name: string): string {
  return (
    `${name}: несколько дней подряд пропущена большая часть приёмов лекарств.\n\n` +
    "Упрекать не нужно. Лучше мягко спросить, всё ли в порядке и не нужна ли помощь. Если пропуски продолжаются, это повод обсудить их с врачом."
  );
}

export function shortSleepText(name: string, recent: number, usual: number): string {
  return (
    `${name}: последние ${SLEEP_SHORT_RUN} ночи сон намного короче обычного, в среднем ${formatHours(recent)} ч ` +
    `(обычно около ${formatHours(usual)} ч).\n\n` +
    "Иногда так бывает из-за дел или волнения. Можно спросить, как спится и как самочувствие, спокойно и без тревоги в голосе. " +
    "Если короткий сон держится несколько дней, это повод обсудить его с врачом."
  );
}

// --------------------------------------------------------------- runner

/** Sends every due supporter alert. Returns how many messages went out. */
export async function sendDueSupportAlerts(telegram: Telegram, now = new Date()): Promise<number> {
  const links = await prisma.supportLink.findMany({
    where: {
      status: "active",
      supporterTelegramId: { not: null },
      OR: [
        { alertNoCheckinDays: { not: null } },
        { alertLowMood: true },
        { alertMissedMeds: true },
        { alertShortSleep: true },
      ],
    },
    include: { patient: { select: { id: true, name: true, timezone: true, consentAt: true } } },
  });

  const keyboard = openMiniAppKeyboard("/miniapp/support", "Открыть");
  const since = new Date(now.getTime() - (SUPPORT_ALERT_RUN_DAYS + 2) * DAY);
  let sent = 0;

  for (const link of links) {
    if (!link.supporterTelegramId || !link.patient.consentAt) continue;
    const name = link.patient.name.trim().split(/\s+/)[0] || link.patient.name;
    const tz = link.patient.timezone;
    const wantMood = link.alertLowMood && scopeAtLeast(link.scope, "mood");
    const wantMeds = link.alertMissedMeds && scopeAtLeast(link.scope, "extended");
    const wantSleep = link.alertShortSleep && scopeAtLeast(link.scope, "mood");
    const sleepDates = lastDates(SLEEP_USUAL_DAYS + SLEEP_SHORT_RUN, now, tz);
    const sleepSince = new Date(now.getTime() - (SLEEP_USUAL_DAYS + SLEEP_SHORT_RUN + 1) * DAY);

    const [last, recent, intakes, sleepCheckIns, diary] = await Promise.all([
      link.alertNoCheckinDays
        ? prisma.checkIn.findFirst({
            where: { patientId: link.patientId },
            orderBy: { date: "desc" },
            select: { date: true },
          })
        : Promise.resolve(null),
      wantMood || wantMeds
        ? prisma.checkIn.findMany({
            where: { patientId: link.patientId, date: { gte: since } },
            select: { date: true, mood: true, medsStatus: true },
          })
        : Promise.resolve([]),
      wantMeds
        ? prisma.medicationIntake.findMany({
            where: { patientId: link.patientId, scheduledFor: { gte: since, lte: now } },
            select: { scheduledFor: true, status: true },
          })
        : Promise.resolve([]),
      wantSleep
        ? prisma.checkIn.findMany({
            where: { patientId: link.patientId, date: { gte: sleepSince } },
            select: { date: true, sleepHours: true },
          })
        : Promise.resolve([]),
      wantSleep
        ? prisma.sleepEntry.findMany({
            where: { patientId: link.patientId, date: { gte: sleepSince } },
            select: { date: true, hours: true },
          })
        : Promise.resolve([]),
    ]);

    const due: {
      text: string;
      field: "alertNoCheckinSentAt" | "alertLowMoodSentAt" | "alertMissedMedsSentAt" | "alertShortSleepSentAt";
    }[] = [];
    if (link.alertNoCheckinDays && noCheckinEpisode(last?.date ?? null, link.alertNoCheckinDays, link.alertNoCheckinSentAt, now)) {
      due.push({ text: noCheckinText(name, link.alertNoCheckinDays), field: "alertNoCheckinSentAt" });
    }
    if (wantMood && lowMoodEpisode(recent, tz, link.alertLowMoodSentAt, now)) {
      due.push({ text: lowMoodText(name), field: "alertLowMoodSentAt" });
    }
    if (wantMeds && missedMedsEpisode(intakes, recent, tz, link.alertMissedMedsSentAt, now)) {
      due.push({ text: missedMedsText(name), field: "alertMissedMedsSentAt" });
    }
    if (wantSleep) {
      const ep = shortSleepEpisode(nightsFrom(sleepDates, sleepCheckIns, diary, tz), link.alertShortSleepSentAt);
      if (ep) due.push({ text: shortSleepText(name, ep.recent, ep.usual), field: "alertShortSleepSentAt" });
    }

    for (const d of due) {
      try {
        await telegram.sendMessage(link.supporterTelegramId, d.text, keyboard);
        await prisma.supportLink.update({ where: { id: link.id }, data: { [d.field]: now } });
        sent++;
      } catch (e) {
        // A supporter who blocked the bot must not stop the run; the marker
        // stays unset so a later run retries.
        console.error("support alert failed:", e);
      }
    }
  }

  return sent;
}
