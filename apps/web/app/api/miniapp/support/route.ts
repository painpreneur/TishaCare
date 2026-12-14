import { NextRequest, NextResponse } from "next/server";
import { resolveTelegramUser } from "@/lib/telegramAuth";
import { listSupportedNames, listSupportedPeople } from "@/lib/supportLink";

// Supporter side: everyone this Telegram user supports. Keyed on the Telegram
// account alone; a supporter has no Patient row (but may also be a patient).
export async function GET(req: NextRequest) {
  const user = resolveTelegramUser(req);
  if (!user) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  // ?lite=1: names only, for the patient app's «Вы поддерживаете» card.
  if (req.nextUrl.searchParams.get("lite") === "1") {
    return NextResponse.json({ people: await listSupportedNames(user.id) });
  }
  try {
    return NextResponse.json({ people: await listSupportedPeople(user.id) });
  } catch (e) {
    console.error("support list failed:", e);
    return NextResponse.json({ error: "Не удалось загрузить" }, { status: 500 });
  }
}
