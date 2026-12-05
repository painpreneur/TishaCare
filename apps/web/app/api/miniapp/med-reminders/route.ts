import { NextRequest, NextResponse } from "next/server";
import { prisma, isValidTimezone } from "@tishacare/db";
import { resolveMiniAppPatient, resolveConsentedPatient } from "@/lib/telegramAuth";

// The patient's per-dose med-intake nudges in the bot: on/off, discreet mode
// (no drug names in the notification) and the timezone the intake times are
// in. See packages/bot-core/medReminders.ts.

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const patient = await prisma.patient.findUnique({
    where: { id: auth.patientId },
    select: { medReminderEnabled: true, medReminderDiscreet: true, timezone: true },
  });
  return NextResponse.json({
    enabled: !!patient?.medReminderEnabled,
    discreet: patient?.medReminderDiscreet ?? true,
    timezone: patient?.timezone ?? null,
  });
}

export async function PUT(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const data: { medReminderEnabled?: boolean; medReminderDiscreet?: boolean; timezone?: string } = {};
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") {
      return NextResponse.json({ error: "Ожидается enabled: boolean" }, { status: 400 });
    }
    data.medReminderEnabled = body.enabled;
  }
  if (body.discreet !== undefined) {
    if (typeof body.discreet !== "boolean") {
      return NextResponse.json({ error: "Ожидается discreet: boolean" }, { status: 400 });
    }
    data.medReminderDiscreet = body.discreet;
  }
  // The device's zone, sent by the Mini App; an unknown value is ignored
  // rather than failing the toggle.
  if (isValidTimezone(body.timezone)) data.timezone = body.timezone;

  const patient = await prisma.patient.update({
    where: { id: auth.patientId },
    data,
    select: { medReminderEnabled: true, medReminderDiscreet: true, timezone: true },
  });
  return NextResponse.json({
    ok: true,
    enabled: patient.medReminderEnabled,
    discreet: patient.medReminderDiscreet,
    timezone: patient.timezone,
  });
}
