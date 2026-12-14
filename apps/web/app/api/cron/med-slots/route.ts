import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { bot } from "@/lib/bot";
import { runMedSlots } from "@tishacare/bot-core";

// Per-dose med-intake reminders. Legacy Vercel Hobby crons run once a day, so
// this is called every 15 minutes by a Vercel Schedule (apps/web/vercel.json,
// "schedules"; Hobby runs it somewhere inside each 15-minute window).
// Idempotent: a late or doubled tick only shifts a reminder.
export const dynamic = "force-dynamic";

// Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set in
// its env. Without it a Schedule call carries no key, so then the scheduler's
// own headers are accepted. They can be forged, but a forged call can do no
// harm: every step is idempotent (each dose is sent once at most) and the
// answer holds counts only. The hashed key is the one the old GitHub pinger
// used; it still works for a manual call.
const PINGER_KEY_SHA256 = "f4aec24efbd0651a4060e0d9f4822eef3cbf0ff823f291bb3c68ebfb4c679766";

function authorized(req: NextRequest): boolean {
  const envSecret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (header?.startsWith("Bearer ")) {
    const token = header.slice("Bearer ".length);
    if (envSecret && token === envSecret) return true;
    const got = createHash("sha256").update(token).digest();
    if (timingSafeEqual(got, Buffer.from(PINGER_KEY_SHA256, "hex"))) return true;
  }
  return (
    !envSecret &&
    (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/") &&
    req.headers.has("x-vercel-cron-schedule")
  );
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const stats = await runMedSlots(bot.telegram);
  return NextResponse.json({ ok: true, ...stats });
}
