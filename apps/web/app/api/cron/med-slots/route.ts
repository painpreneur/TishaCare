import { NextRequest, NextResponse } from "next/server";
import { bot } from "@/lib/bot";
import { runMedSlots } from "@tishacare/bot-core";

// Per-dose med-intake reminders. Vercel Hobby crons run once a day, so this is
// hit every 5 minutes by a GitHub Actions schedule
// (.github/workflows/med-slots-pinger.yml) with the same
// `Authorization: Bearer $CRON_SECRET` header Vercel Cron uses. Idempotent:
// a missed or doubled tick only shifts a reminder by one interval.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const stats = await runMedSlots(bot.telegram);
  return NextResponse.json({ ok: true, ...stats });
}
