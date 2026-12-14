import { NextRequest, NextResponse } from "next/server";
import { resolveConsentedPatient } from "@/lib/telegramAuth";
import {
  SupportLinkError,
  createSupportInvite,
  listSupportLinks,
  listSupportMessagesForPatient,
} from "@/lib/supportLink";

// «Близкие», patient side: the people the patient has invited.
export async function GET(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  // Opening «Близкие» marks the received «знаки поддержки» read.
  const [links, messages] = await Promise.all([
    listSupportLinks(auth.patientId),
    listSupportMessagesForPatient(auth.patientId),
  ]);
  return NextResponse.json({ links, messages });
}

// New invite. Returns the one-time t.me link; only its hash is stored, so this
// response is the only place the link is ever shown.
export async function POST(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  try {
    const invite = await createSupportInvite(
      auth.patientId,
      String(body.label ?? ""),
      body.consent === true,
      body.scope ?? "signal",
      body.alerts ?? null
    );
    return NextResponse.json(invite);
  } catch (e) {
    if (e instanceof SupportLinkError) return NextResponse.json({ error: e.message }, { status: e.httpStatus });
    throw e;
  }
}
