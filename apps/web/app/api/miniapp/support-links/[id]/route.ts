import { NextRequest, NextResponse } from "next/server";
import { resolveConsentedPatient } from "@/lib/telegramAuth";
import { SupportLinkError, actOnSupportLink, type SupportPatientAction } from "@/lib/supportLink";

const ACTIONS: SupportPatientAction[] = ["pause", "resume", "revoke", "reissue", "scope", "messages", "ask"];

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const action = body.action as SupportPatientAction;
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });

  try {
    return NextResponse.json({ ok: true, ...(await actOnSupportLink(auth.patientId, params.id, action, {
      scope: body.scope,
      consent: body.consent === true,
      alerts: body.alerts,
      enabled: body.enabled,
    })) });
  } catch (e) {
    if (e instanceof SupportLinkError) return NextResponse.json({ error: e.message }, { status: e.httpStatus });
    throw e;
  }
}
