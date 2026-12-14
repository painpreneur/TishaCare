import { NextRequest, NextResponse } from "next/server";
import { resolveTelegramUser } from "@/lib/telegramAuth";
import { SupportLinkError, leaveSupportLink } from "@/lib/supportLink";

// The supporter stops following this person.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = resolveTelegramUser(req);
  if (!user) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  try {
    await leaveSupportLink(user.id, params.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SupportLinkError) return NextResponse.json({ error: e.message }, { status: e.httpStatus });
    throw e;
  }
}
