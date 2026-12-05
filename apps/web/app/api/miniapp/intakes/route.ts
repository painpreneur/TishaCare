import { NextRequest, NextResponse } from "next/server";
import { prisma, recentSlots, formatLocalTime, localParts } from "@tishacare/db";
import { resolveMiniAppPatient, resolveConsentedPatient } from "@/lib/telegramAuth";
import { bot } from "@/lib/bot";

// The patient's doses for today plus yesterday's unanswered ones, for the
// "Сегодня" block on the home screen. Doses come from the schedule
// (Medication.times), merged with any MedicationIntake rows already there, so
// the block works with bot reminders off too. Marking a dose here upserts its
// row; a dose not yet sent by the bot then never gets a reminder.

type Dose = {
  medicationId: string;
  name: string;
  dosage: string;
  scheduledFor: string;
  time: string;
  day: "today" | "yesterday";
  status: string;
};

async function loadDoses(patientId: string, now = new Date()) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      timezone: true,
      medications: {
        where: { status: "active" },
        select: { id: true, name: true, dosage: true, times: true, frequency: true, createdAt: true },
        orderBy: { name: "asc" },
      },
    },
  });
  if (!patient) return null;
  const tz = patient.timezone;
  const today = localParts(now, tz);
  const isToday = (d: Date) => {
    const p = localParts(d, tz);
    return p.year === today.year && p.month === today.month && p.day === today.day;
  };

  const since = new Date(now.getTime() - 2 * 86_400_000);
  const rows = await prisma.medicationIntake.findMany({
    where: { patientId, scheduledFor: { gte: since } },
    select: { medicationId: true, scheduledFor: true, status: true },
  });
  const statusOf = new Map(rows.map((r) => [`${r.medicationId}|${r.scheduledFor.toISOString()}`, r.status]));

  const doses: Dose[] = [];
  for (const m of patient.medications) {
    for (const at of recentSlots(m, tz, now)) {
      if (at.getTime() < m.createdAt.getTime()) continue;
      const status = statusOf.get(`${m.id}|${at.toISOString()}`) ?? "pending";
      const day = isToday(at) ? "today" : "yesterday";
      // Yesterday only matters while something is still open there.
      if (day === "yesterday" && (status === "taken" || status === "skipped")) continue;
      doses.push({
        medicationId: m.id,
        name: m.name,
        dosage: m.dosage,
        scheduledFor: at.toISOString(),
        time: formatLocalTime(at, tz),
        day,
        status,
      });
    }
  }
  doses.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor) || a.name.localeCompare(b.name));
  return { doses, patient };
}

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const res = await loadDoses(auth.patientId);
  return NextResponse.json({ doses: res?.doses ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await resolveConsentedPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { medicationId, scheduledFor, status } = body ?? {};
  if (typeof medicationId !== "string" || typeof scheduledFor !== "string" || !["taken", "skipped"].includes(status)) {
    return NextResponse.json({ error: "Неверный запрос" }, { status: 400 });
  }

  // Only a dose that is on today's / yesterday's schedule can be marked.
  const res = await loadDoses(auth.patientId);
  const dose = res?.doses.find((d) => d.medicationId === medicationId && d.scheduledFor === scheduledFor);
  const known = await prisma.medicationIntake.findUnique({
    where: { medicationId_scheduledFor: { medicationId, scheduledFor: new Date(scheduledFor) } },
  });
  if (!dose && !(known && known.patientId === auth.patientId)) {
    return NextResponse.json({ error: "Этот приём нельзя отметить" }, { status: 404 });
  }

  const at = new Date(scheduledFor);
  const data = { status, respondedAt: new Date(), source: "miniapp", snoozedUntil: null };
  const intake = await prisma.medicationIntake.upsert({
    where: { medicationId_scheduledFor: { medicationId, scheduledFor: at } },
    update: data,
    create: { patientId: auth.patientId, medicationId, scheduledFor: at, ...data },
  });

  // If the bot already asked about this slot and it is now fully answered,
  // take the buttons off that message so it doesn't look open.
  if (intake.tgMessageId) {
    const slot = await prisma.medicationIntake.findMany({
      where: { patientId: auth.patientId, scheduledFor: at },
      select: { status: true },
    });
    const patient = await prisma.patient.findUnique({
      where: { id: auth.patientId },
      select: { telegramId: true, timezone: true },
    });
    if (patient?.telegramId && slot.every((s) => s.status === "taken" || s.status === "skipped")) {
      await bot.telegram
        .editMessageText(
          patient.telegramId,
          intake.tgMessageId,
          undefined,
          `✅ Приём в ${formatLocalTime(at, patient.timezone)} отмечен в приложении.`
        )
        .catch(() => {});
    }
  }

  return NextResponse.json({ ok: true, status: intake.status });
}
