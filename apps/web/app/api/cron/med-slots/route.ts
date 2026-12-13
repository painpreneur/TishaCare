import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { bot } from "@/lib/bot";
import { runMedSlots } from "@tishacare/bot-core";

// Per-dose med-intake reminders. Vercel Hobby crons run once a day, so this is
// hit every 5 minutes by a GitHub Actions schedule
// (.github/workflows/med-slots-pinger.yml). Idempotent: a missed or doubled
// tick only shifts a reminder by one interval.
export const dynamic = "force-dynamic";

// The pinger's key lives only in the GitHub repository secret CRON_SECRET; the
// code keeps just its SHA-256 (a random 256-bit key can't be recovered from
// it), so rotating the key needs no Vercel env change. To rotate: generate a
// new key, store it in the GitHub secret and replace this hash.
const PINGER_KEY_SHA256 = "f4aec24efbd0651a4060e0d9f4822eef3cbf0ff823f291bb3c68ebfb4c679766";

function authorized(header: string | null): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  const token = header.slice("Bearer ".length);
  const envSecret = process.env.CRON_SECRET;
  if (envSecret && token === envSecret) return true;
  const got = createHash("sha256").update(token).digest();
  return timingSafeEqual(got, Buffer.from(PINGER_KEY_SHA256, "hex"));
}

export async function GET(req: NextRequest) {
  if (!authorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const stats = await runMedSlots(bot.telegram);
  return NextResponse.json({ ok: true, ...stats });
}
