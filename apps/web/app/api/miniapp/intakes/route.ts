import { NextRequest, NextResponse } from "next/server";
import {
  prisma,
  recentSlots,
  freeSlots,
  formatLocalTime,
  localParts,
  localToday,
  addDays,
  atLocalTime,
  formatDay,
  DEPOT_CHECK_TIME,
  syncTitrationDoses,
  readSteps,
  titrationWatchActive,
} from "@tishacare/db";
import { markDepotDone } from "@tishacare/bot-core";
import { resolveMiniAppPatient, resolveConsentedPatient } from "@/lib/telegramAuth";
import { bot } from "@/lib/bot";

// The patient's doses for today and yesterday, for the "Приём препаратов"
// block: marked or not, so either day's marks can be set or corrected. Doses come from the schedule
// (Medication.times), merged with any MedicationIntake rows already there, so
// the block works with bot reminders off too. Marking a dose here upserts its
// row; a dose not yet sent by the bot then never gets a reminder.
//
// After the intake times change, a day that already has marked (or reminded)
// doses keeps showing those, at their old times; the new schedule only fills
// in the slots they don't account for (freeSlots). Otherwise a dose marked at
// 09:00 would vanish from the block, 10:00 would show up unmarked, and marking
// it again would count the day twice.

type Dose = {
  /** oral dose | depot injection due (today or overdue) | depot tomorrow (heads-up only) */
  kind: "oral" | "depot_due" | "depot_soon";
  /** depot_due: the planned day, "DD.MM", when it is already past */
  overdueSince?: string;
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
        select: {
          id: true,
          name: true,
          dosage: true,
          times: true,
          frequency: true,
          createdAt: true,
          form: true,
          nextDoseOn: true,
          titrationSteps: true,
        },
        orderBy: { name: "asc" },
      },
    },
  });
  if (!patient) return null;
  const tz = patient.timezone;
  const today = localParts(now, tz);
  const yesterday = localParts(new Date(now.getTime() - 86_400_000), tz);
  const sameDay = (a: ReturnType<typeof localParts>, b: ReturnType<typeof localParts>) =>
    a.year === b.year && a.month === b.month && a.day === b.day;
  const isToday = (d: Date) => sameDay(localParts(d, tz), today);
  const isYesterday = (d: Date) => sameDay(localParts(d, tz), yesterday);

  const since = new Date(now.getTime() - 2 * 86_400_000);
  const rows = await prisma.medicationIntake.findMany({
    where: { patientId, scheduledFor: { gte: since } },
    select: { medicationId: true, scheduledFor: true, status: true, sentAt: true },
  });
  const statusOf = new Map(rows.map((r) => [`${r.medicationId}|${r.scheduledFor.toISOString()}`, r.status]));

  const doses: Dose[] = [];
  const todayDay = localToday(tz, now);
  for (const m of patient.medications) {
    if (m.form === "depot") {
      if (!m.nextDoseOn) continue;
      const at = atLocalTime(m.nextDoseOn, DEPOT_CHECK_TIME, tz);
      const base = { medicationId: m.id, name: m.name, dosage: m.dosage, scheduledFor: at.toISOString() };
      if (m.nextDoseOn.getTime() === addDays(todayDay, 1).getTime()) {
        doses.push({ ...base, kind: "depot_soon", time: "завтра", day: "today", status: "pending" });
      } else if (m.nextDoseOn.getTime() <= todayDay.getTime()) {
        const row = await prisma.medicationIntake.findUnique({
          where: { medicationId_scheduledFor: { medicationId: m.id, scheduledFor: at } },
          select: { status: true },
        });
        doses.push({
          ...base,
          kind: "depot_due",
          time: "укол",
          day: "today",
          status: row?.status ?? "pending",
          overdueSince: m.nextDoseOn.getTime() < todayDay.getTime() ? formatDay(m.nextDoseOn) : undefined,
        });
      }
      continue;
    }
    const slots = recentSlots(m, tz, now).filter((at) => at.getTime() >= m.createdAt.getTime());
    const kept = rows.filter(
      (r) =>
        r.medicationId === m.id &&
        (r.status !== "pending" || r.sentAt != null) &&
        (isToday(r.scheduledFor) || isYesterday(r.scheduledFor))
    );
    const list = [
      ...kept.map((r) => ({ at: r.scheduledFor, status: r.status })),
      ...freeSlots(slots, kept, tz).map((at) => ({
        at,
        status: statusOf.get(`${m.id}|${at.toISOString()}`) ?? "pending",
      })),
    ];
    for (const d of list) {
      // Yesterday comes whole, marked doses too, so a wrong mark can be fixed.
      doses.push({
        kind: "oral",
        medicationId: m.id,
        name: m.name,
        dosage: m.dosage,
        scheduledFor: d.at.toISOString(),
        time: formatLocalTime(d.at, tz),
        day: isToday(d.at) ? "today" : "yesterday",
        status: d.status,
      });
    }
  }
  doses.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor) || a.name.localeCompare(b.name));
  // Courses in a titration (or just past it): the home block offers "rash".
  const rashWatch = patient.medications
    .filter((m) => {
      const steps = readSteps(m.titrationSteps);
      return steps != null && titrationWatchActive(steps, todayDay);
    })
    .map((m) => ({ medicationId: m.id, name: m.name }));
  return { doses, patient, rashWatch };
}

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  await syncTitrationDoses(prisma, { patientId: auth.patientId });
  const res = await loadDoses(auth.patientId);
  return NextResponse.json({ doses: res?.doses ?? [], rashWatch: res?.rashWatch ?? [] });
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
  if (dose?.kind === "depot_soon") {
    return NextResponse.json({ error: "Укол завтра, отметить можно в день укола" }, { status: 400 });
  }
  const intake = await prisma.medicationIntake.upsert({
    where: { medicationId_scheduledFor: { medicationId, scheduledFor: at } },
    update: data,
    create: { patientId: auth.patientId, medicationId, scheduledFor: at, ...data },
  });

  if (dose?.kind === "depot_due") {
    const next = status === "taken" ? await markDepotDone(intake.id, "miniapp") : null;
    const tg = await prisma.patient.findUnique({ where: { id: auth.patientId }, select: { telegramId: true } });
    if (intake.tgMessageId && tg?.telegramId) {
      await bot.telegram
        .editMessageText(
          tg.telegramId,
          intake.tgMessageId,
          undefined,
          status === "taken" ? "💉 Укол отмечен в приложении." : "Отмечено в приложении: укол пока не сделан."
        )
        .catch(() => {});
    }
    return NextResponse.json({ ok: true, status, next: next ? formatDay(next) : null });
  }

  // If the bot already asked about this slot and it is now fully answered,
  // take the buttons off that message so it doesn't look open.
  if (intake.tgMessageId) {
    const slot = await prisma.medicationIntake.findMany({
      where: { patientId: auth.patientId, scheduledFor: at, medication: { form: "oral" } },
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
