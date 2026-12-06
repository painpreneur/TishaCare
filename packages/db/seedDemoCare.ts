// Demo scenarios for the medication features (per-dose marks, depot
// injections with coverage, dose titration, rash reports) and ICD diagnoses,
// added on top of the base seed so every screen has something to show:
//   Иван Петров    (Mini App dev user) on track: tablets marked in the bot,
//                  lamotrigine titration at step 2, depot injection tomorrow.
//   Мария Кузнецова depot coverage broken (overdue past the tolerance window)
//                  and a run of skipped quetiapine doses.
//   Ольга Соколова  rash during lamotrigine titration, then 5 days off it:
//                  the top of "Требуют внимания".
// Dates are relative to the seed run. Courses get createdAt = startedAt: doses
// before a course's createdAt are never shown or reminded.

import type { PrismaClient } from "@prisma/client";
import { effectiveTimes, localParts, zonedToUtc, localToday, addDays, generateInviteCode } from "./index";

const TZ = "Europe/Moscow";
const DAY = 86_400_000;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const today = () => localToday(TZ);

/** Doses of a tablet course over the last `days` days (today: only past times). */
async function seedIntakes(
  prisma: PrismaClient,
  patientId: string,
  med: { id: string; times: string[]; frequency: number },
  days: number,
  statusFor: (dayOffset: number, slot: number) => "taken" | "skipped" | "no_answer"
) {
  const now = Date.now();
  const rows = [];
  for (let back = days; back >= 0; back--) {
    const p = localParts(new Date(now - back * DAY), TZ);
    effectiveTimes(med).forEach((t, slot) => {
      const at = zonedToUtc(p.year, p.month, p.day, t, TZ);
      if (at.getTime() > now) return;
      const status = statusFor(back, slot);
      rows.push({
        patientId,
        medicationId: med.id,
        scheduledFor: at,
        status,
        sentAt: at,
        respondedAt: status === "no_answer" ? null : new Date(at.getTime() + (5 + slot * 7) * 60_000),
        source: status === "no_answer" ? null : back % 3 === 0 ? "miniapp" : "bot",
      });
    });
  }
  await prisma.medicationIntake.createMany({ data: rows, skipDuplicates: true });
}

/** A marked depot injection on a local day `back` days ago. */
const injection = (patientId: string, medicationId: string, back: number) => {
  const at = new Date(Date.now() - back * DAY);
  at.setUTCHours(9, 0, 0, 0); // 12:00 Moscow, the "done?" time
  return { patientId, medicationId, scheduledFor: at, status: "taken", sentAt: at, respondedAt: at, source: "bot" };
};

const steps = (startBack: number, plan: [number, string][]) =>
  plan.map(([day, dosage]) => ({ from: dayKey(addDays(today(), day - startBack)), dosage, frequency: 1 }));

export async function seedCareScenarios(
  prisma: PrismaClient,
  opts: {
    clinicId: string;
    doctorId: string;
    ivanId: string;
    mariaId: string;
  }
) {
  const { clinicId, doctorId, ivanId, mariaId } = opts;
  const lamotrigine: [number, string][] = [
    [0, "25 мг"],
    [14, "50 мг"],
    [28, "100 мг"],
    [35, "200 мг"],
  ];
  const doctorCourse = { prescriberType: "doctor", prescriberDoctorId: doctorId, status: "active" } as const;

  // ---- Иван: everything on track ------------------------------------------
  await prisma.patient.update({
    where: { id: ivanId },
    data: { medReminderEnabled: true, medReminderDiscreet: false, timezone: TZ },
  });
  const ivanQuet = await prisma.medication.findFirstOrThrow({ where: { patientId: ivanId, status: "active" } });
  await prisma.medication.update({
    where: { id: ivanQuet.id },
    data: { times: ["09:00", "22:00"], createdAt: ivanQuet.startedAt },
  });
  await seedIntakes(prisma, ivanId, { ...ivanQuet, times: ["09:00", "22:00"] }, 30, (back, slot) =>
    (back * 7 + slot * 3) % 23 === 0 ? "skipped" : (back * 5 + slot) % 11 === 0 ? "no_answer" : "taken"
  );
  // Re-titration of lamotrigine (the old course is in "Отменённые"): day 18 of
  // the plan, so step 2 (50 мг), next step in 10 days.
  const ivanSteps = steps(18, lamotrigine);
  const ivanLamo = await prisma.medication.create({
    data: {
      ...doctorCourse,
      patientId: ivanId,
      name: "Ламотриджин",
      dosage: "50 мг",
      frequency: 1,
      times: ["09:00"],
      reason: "Повторная титрация после перерыва",
      startedAt: addDays(today(), -18),
      createdAt: addDays(today(), -18),
      titrationSteps: ivanSteps,
    },
  });
  await seedIntakes(prisma, ivanId, ivanLamo, 18, (back) => (back === 9 ? "no_answer" : "taken"));
  // Depot: two on-time injections, the next one tomorrow (Mini App shows
  // "Завтра укол", the bot sends the evening notice).
  const ivanDepot = await prisma.medication.create({
    data: {
      ...doctorCourse,
      patientId: ivanId,
      name: "Палиперидона пальмитат",
      dosage: "100 мг",
      frequency: 1,
      form: "depot",
      intervalDays: 28,
      depotGraceDays: 7,
      nextDoseOn: addDays(today(), 1),
      reason: "Поддерживающая терапия",
      startedAt: addDays(today(), -55),
      createdAt: addDays(today(), -55),
    },
  });
  await prisma.medicationIntake.createMany({
    data: [injection(ivanId, ivanDepot.id, 55), injection(ivanId, ivanDepot.id, 27)],
  });

  // ---- Мария: depot coverage broken, skipped tablets --------------------------
  await prisma.patient.update({ where: { id: mariaId }, data: { medReminderEnabled: true, timezone: TZ } });
  const mariaQuet = await prisma.medication.findFirstOrThrow({ where: { patientId: mariaId, status: "active" } });
  await prisma.medication.update({ where: { id: mariaQuet.id }, data: { createdAt: mariaQuet.startedAt } });
  await seedIntakes(prisma, mariaId, mariaQuet, 21, (back, slot) =>
    back <= 1 ? "skipped" : (back + slot) % 6 === 0 ? "no_answer" : (back + slot) % 9 === 0 ? "skipped" : "taken"
  );
  // Injections 80 and 52 days ago (on time), then none: covered until 24 days
  // ago, 7-day tolerance, so "покрытие прервано" with a red band on the chart.
  const mariaDepot = await prisma.medication.create({
    data: {
      ...doctorCourse,
      patientId: mariaId,
      name: "Галоперидола деканоат",
      dosage: "50 мг",
      frequency: 1,
      form: "depot",
      intervalDays: 28,
      depotGraceDays: 7,
      nextDoseOn: addDays(today(), -24),
      reason: "Профилактика обострений",
      startedAt: addDays(today(), -80),
      createdAt: addDays(today(), -80),
    },
  });
  await prisma.medicationIntake.createMany({
    data: [injection(mariaId, mariaDepot.id, 80), injection(mariaId, mariaDepot.id, 52)],
  });

  // ---- Ольга: rash during titration, then off the drug -------------------------
  const olga = await prisma.patient.create({
    data: {
      clinicId,
      name: "Ольга Соколова",
      birthDate: new Date(Date.UTC(1991, 5, 21)),
      inviteCode: generateInviteCode(),
      anamnesis: "БАР II типа, депрессивные эпизоды. Начата титрация ламотриджина.",
      consentAt: new Date(),
      consentVersion: "2026-08-27",
      medReminderEnabled: true,
      timezone: TZ,
    },
  });
  await prisma.careLink.create({
    data: { patientId: olga.id, doctorId, status: "active", requestedBy: "patient", activatedAt: addDays(today(), -22), createdAt: addDays(today(), -22) },
  });
  for (let back = 21; back >= 0; back--) {
    if (back === 3 || back === 11) continue;
    const date = new Date(Date.now() - back * DAY);
    date.setHours(10, 15);
    await prisma.checkIn.create({
      data: {
        patientId: olga.id,
        date,
        // low mood that started to lift, then dipped after stopping the drug
        mood: back > 12 ? -1 : back > 5 ? 0 : -1,
        sleepHours: 6 + ((back * 3) % 4) * 0.5,
        energyLevel: back > 12 ? 2 : 3,
        stateTags: back === 5 ? JSON.stringify(["anxious"]) : null,
        note: back === 5 ? "на руках и шее появилась сыпь, перестала пить ламотриджин" : null,
      },
    });
  }
  const olgaLamo = await prisma.medication.create({
    data: {
      ...doctorCourse,
      patientId: olga.id,
      name: "Ламотриджин",
      dosage: "50 мг",
      frequency: 1,
      times: ["21:00"],
      reason: "Профилактика депрессивных фаз",
      startedAt: addDays(today(), -20),
      createdAt: addDays(today(), -20),
      titrationSteps: steps(20, lamotrigine),
    },
  });
  await seedIntakes(prisma, olga.id, olgaLamo, 20, (back) => (back <= 5 ? "skipped" : "taken"));
  await prisma.medicationReport.create({
    data: {
      medicationId: olgaLamo.id,
      patientId: olga.id,
      date: new Date(Date.now() - 5 * DAY),
      sideEffectTags: "rash",
      note: "Отмечено в боте во время титрации",
    },
  });

  // ---- МКБ-10 diagnoses ---------------------------------------------------------
  await prisma.patientDiagnosis.createMany({
    data: [
      { patientId: ivanId, code: "F31.8", name: "Другие биполярные аффективные расстройства", primary: true },
      { patientId: ivanId, code: "G47.0", name: "Нарушения засыпания и поддержания сна [бессонница]", position: 1 },
      { patientId: mariaId, code: "F25.0", name: "Шизоаффективное расстройство, маниакальный тип", primary: true },
      { patientId: olga.id, code: "F31.8", name: "Другие биполярные аффективные расстройства", primary: true },
    ],
  });

  return { olga };
}
