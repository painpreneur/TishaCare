import { NextRequest, NextResponse } from "next/server";
import { resolveTelegramUser } from "@/lib/telegramAuth";
import { listSupportedPeople } from "@/lib/supportLink";

// Supporter side: everyone this Telegram user supports. Keyed on the Telegram
// account alone; a supporter has no Patient row (but may also be a patient).
export async function GET(req: NextRequest) {
  const user = resolveTelegramUser(req);
  if (!user) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  return NextResponse.json({ people: await listSupportedPeople(user.id) });
}
