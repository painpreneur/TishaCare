import { NextRequest, NextResponse } from "next/server";
import { bot } from "@/lib/bot";
import {
  sendDueCheckinReminders,
  sendDueEncounterReminders,
  sendDueReengagement,
  sendDueSupportAlerts,
  runTitration,
} from "@tishacare/bot-core";

// Vercel invokes cron jobs with `Authorization: Bearer $CRON_SECRET` — see
// https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs.
// Runs once a day (Hobby limit): every bot nudge rides the same slot.
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Med-intake nudges are per dose time now: /api/cron/med-slots.
  // Titrated doses also switch here, so they follow the plan without the pinger.
  const [checkins, encounters, reengagement, titration, supportAlerts] = await Promise.all([
    sendDueCheckinReminders(bot.telegram),
    sendDueEncounterReminders(bot.telegram),
    sendDueReengagement(bot.telegram),
    runTitration(bot.telegram),
    // «Близкие»: opt-in messages to a patient's supporters (no check-ins, low mood, missed meds).
    sendDueSupportAlerts(bot.telegram),
  ]);
  return NextResponse.json({ ok: true, checkins, encounters, reengagement, titration, supportAlerts });
}
