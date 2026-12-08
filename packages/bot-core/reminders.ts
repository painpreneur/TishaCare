import type { Telegram } from "telegraf";
import { prisma } from "@tishacare/db";
import { openMiniAppKeyboard } from "./menu";
import { REENGAGE_GAP_DAYS } from "./reengagement";

/**
 * Sends the daily evening check-in nudge to every active patient. Those who
 * have already checked in today get a thank-you variant instead. "Active" means
 * a check-in within the last REENGAGE_GAP_DAYS days (or none ever) and not
 * opted out.
 * Lapsed patients get sendDueReengagement instead.
 * Shared by the Vercel Cron route (apps/web) and the local scheduler (apps/bot).
 *
 * Send failures (e.g. the user blocked the bot) are swallowed per-patient.
 */
export async function sendDueCheckinReminders(telegram: Telegram): Promise<number> {
  const patients = await prisma.patient.findMany({
    where: { telegramId: { not: null }, checkinReminderEnabled: true },
    include: { checkIns: { orderBy: { date: "desc" }, take: 1 } },
  });

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const gapBefore = new Date(Date.now() - REENGAGE_GAP_DAYS * 24 * 60 * 60 * 1000);

  const keyboard = openMiniAppKeyboard("/miniapp/checkin");
  const text = "Привет! Не забудьте отметить своё состояние сегодня ❤️";
  const doneText = "Спасибо, что отметились сегодня ❤️ Если к вечеру что-то изменилось, можно добавить ещё одну отметку.";

  let sent = 0;
  for (const patient of patients) {
    if (!patient.telegramId) continue;

    const last = patient.checkIns[0];
    if (last && last.date < gapBefore) continue; // lapsed — handled by re-engagement

    const checkedInToday = last != null && last.date >= startOfDay;
    await telegram.sendMessage(patient.telegramId, checkedInToday ? doneText : text, keyboard).catch(() => {});
    sent++;
  }

  return sent;
}
