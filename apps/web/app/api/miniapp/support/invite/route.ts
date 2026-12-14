import { NextRequest, NextResponse } from "next/server";
import { resolveTelegramUser } from "@/lib/telegramAuth";
import { SupportLinkError, acceptSupportInvite, previewSupportInvite, usedInviteContext } from "@/lib/supportLink";

// Preview of an invite before accepting. POST (not GET) so the token travels in
// the body, never in a URL that could land in logs.
export async function POST(req: NextRequest) {
  const user = resolveTelegramUser(req);
  if (!user) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const token = String(body.token ?? "");

  if (body.accept !== true) {
    const preview = await previewSupportInvite(token);
    if (!preview) {
      const ctx = await usedInviteContext(token, user.id);
      return NextResponse.json(
        {
          error: ctx.alreadyAccepted
            ? "Вы уже приняли это приглашение."
            : "Ссылка уже использована или устарела. Попросите прислать новую.",
          ...ctx,
        },
        { status: 410 }
      );
    }
    return NextResponse.json(preview);
  }

  try {
    return NextResponse.json(await acceptSupportInvite(token, user));
  } catch (e) {
    if (e instanceof SupportLinkError) return NextResponse.json({ error: e.message }, { status: e.httpStatus });
    throw e;
  }
}
