import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { resolveConsentedPatient } from "@/lib/telegramAuth";
import {
  SupportLinkError,
  createSupportInvite,
  listSupportLinks,
  listSupportMessagesForPatient,
  setShareSupportersWithDoctor,
} from "@/lib/supportLink";

// «Близкие», patient side: the people the patient has invited.
export async function GET(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  // `?lite=1` (the safety plan screen) skips the messages, so it does not mark
  // them read. Opening «Близкие» itself marks the «знаки поддержки» read.
  const lite = req.nextUrl.searchParams.get("lite") === "1";
  const [links, messages, patient] = await Promise.all([
    listSupportLinks(auth.patientId),
    lite ? Promise.resolve([]) : listSupportMessagesForPatient(auth.patientId),
    prisma.patient.findUnique({ where: { id: auth.patientId }, select: { shareSupportersWithDoctor: true } }),
  ]);
  return NextResponse.json({ links, messages, shareWithDoctor: patient?.shareSupportersWithDoctor ?? false });
}

// The patient's "show my close people to my doctor" switch.
export async function PATCH(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.shareWithDoctor !== "boolean") {
    return NextResponse.json({ error: "Нужно shareWithDoctor" }, { status: 400 });
  }
  await setShareSupportersWithDoctor(auth.patientId, body.shareWithDoctor);
  return NextResponse.json({ ok: true });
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
