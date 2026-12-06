// A fuller patient list for the demo doctor: six more connected patients, each
// a recognisable clinical picture, so the dashboard and "Требуют внимания"
// look like a real caseload rather than three test rows.
//   Алексей Новиков   hypomania building: mood up, short sleep, YMRS rising
//   Екатерина Орлова  stable remission on lithium, 90 days of steady entries
//   Дмитрий Козлов    went quiet 9 days ago (the "нет чек-ина" flag)
//   Анна Белова       depressive episode: mood falling, PHQ-9 moderate-severe
//   Сергей Фёдоров    connected two days ago, first entries only
//   Наталья Морозова  mixed state, missed doses, visit tomorrow
// Deterministic (no Math.random) so the demo looks the same on every run.

import type { PrismaClient } from "@prisma/client";
import { generateInviteCode, addDays, localToday } from "./index";
import { scoreSum } from "./questionnaires";

const DAY = 86_400_000;
const TZ = "Europe/Moscow";

interface Day {
  mood: number;
  sleep: number;
  energy: number;
  meds?: "yes" | "partial" | "no";
  tags?: string[];
  note?: string;
}

interface RosterPatient {
  name: string;
  birth: [number, number, number];
  anamnesis: string;
  linkedDaysAgo: number;
  diagnosis: { code: string; name: string };
  /** days back (inclusive) -> the day's entry, or null for no entry */
  day: (back: number) => Day | null;
  historyDays: number;
  course: { name: string; dosage: string; frequency: number; reason: string; startedDaysAgo: number };
  phq9?: number[][];
  ymrs?: number[][];
  encounter?: { inDays: number; status: "planned" | "done"; type: "visit" | "consult"; complaints?: string; plan?: string };
}

const wave = (back: number, period: number) => Math.sin((back / period) * Math.PI * 2);

const ROSTER: RosterPatient[] = [
  {
    name: "Алексей Новиков",
    birth: [1990, 3, 9],
    anamnesis: "БАР I типа, два маниакальных эпизода (2021, 2024). Литий, хорошая приверженность.",
    linkedDaysAgo: 70,
    diagnosis: { code: "F31.1", name: "Биполярное аффективное расстройство, текущий эпизод мании без психотических симптомов" },
    historyDays: 60,
    day: (back) =>
      back <= 6
        ? {
            mood: back <= 3 ? 2 : 1,
            sleep: 4 + (back % 2) * 0.5,
            energy: 5,
            meds: "yes",
            tags: back <= 3 ? ["activated"] : ["activated", "irritable"],
            note: back === 1 ? "сплю по 4 часа и не устаю, много идей по работе" : undefined,
          }
        : { mood: Math.round(wave(back, 20) * 0.6), sleep: 7 + (back % 3) * 0.5, energy: 3, meds: "yes" },
    course: { name: "Лития карбонат", dosage: "900 мг", frequency: 2, reason: "Профилактика маниакальных фаз", startedDaysAgo: 400 },
    ymrs: [
      [0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0],
      [1, 1, 1, 1, 2, 2, 1, 1, 0, 1, 1],
      [2, 3, 2, 3, 4, 4, 2, 2, 2, 1, 2],
    ],
    encounter: { inDays: 2, status: "planned", type: "visit" },
  },
  {
    name: "Екатерина Орлова",
    birth: [1984, 7, 30],
    anamnesis: "БАР II типа, ремиссия более года. Литий в поддерживающей дозе.",
    linkedDaysAgo: 120,
    diagnosis: { code: "F31.7", name: "Биполярное аффективное расстройство, текущая ремиссия" },
    historyDays: 90,
    day: (back) =>
      back % 9 === 4 ? null : { mood: back % 5 === 0 ? 1 : 0, sleep: 7.5 + (back % 2) * 0.5, energy: 3, meds: "yes", tags: ["calm"] },
    course: { name: "Лития карбонат", dosage: "600 мг", frequency: 1, reason: "Поддерживающая терапия", startedDaysAgo: 700 },
    phq9: [
      [0, 1, 1, 0, 0, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0, 0, 0, 0],
    ],
    encounter: {
      inDays: -30,
      status: "done",
      type: "visit",
      complaints: "Жалоб нет, сон и настроение ровные.",
      plan: "Литий 600 мг, контроль концентрации через 3 месяца.",
    },
  },
  {
    name: "Дмитрий Козлов",
    birth: [1998, 0, 17],
    anamnesis: "Циклотимия, обратился после смешанного эпизода. Склонен пропадать при ухудшении.",
    linkedDaysAgo: 45,
    diagnosis: { code: "F34.0", name: "Циклотимия" },
    historyDays: 40,
    day: (back) =>
      back < 9 ? null : { mood: back < 14 ? -1 : 0, sleep: back < 14 ? 9.5 : 7, energy: back < 14 ? 2 : 3, meds: back < 12 ? "partial" : "yes" },
    course: { name: "Вальпроевая кислота", dosage: "500 мг", frequency: 2, reason: "Стабилизация настроения", startedDaysAgo: 45 },
  },
  {
    name: "Анна Белова",
    birth: [1979, 10, 5],
    anamnesis: "Рекуррентное депрессивное расстройство, третий эпизод. Ранее эффективен сертралин.",
    linkedDaysAgo: 35,
    diagnosis: { code: "F33.1", name: "Рекуррентное депрессивное расстройство, текущий эпизод средней степени тяжести" },
    historyDays: 30,
    day: (back) => ({
      mood: back > 14 ? 0 : back > 6 ? -1 : -2,
      sleep: back > 6 ? 6.5 : 5,
      energy: back > 6 ? 2 : 1,
      meds: "yes",
      tags: back <= 6 ? ["slowed"] : undefined,
      note: back === 2 ? "ничего не хочется, с трудом встаю с кровати" : undefined,
    }),
    course: { name: "Сертралин", dosage: "100 мг", frequency: 1, reason: "Депрессивный эпизод", startedDaysAgo: 30 },
    phq9: [
      [1, 2, 1, 2, 1, 1, 1, 0, 0],
      [2, 2, 2, 2, 2, 2, 2, 1, 0],
      [3, 3, 2, 3, 2, 2, 2, 1, 0],
    ],
    encounter: { inDays: 5, status: "planned", type: "consult" },
  },
  {
    name: "Сергей Фёдоров",
    birth: [2001, 4, 22],
    anamnesis: "Направлен после первичного приёма, диагноз уточняется.",
    linkedDaysAgo: 2,
    diagnosis: { code: "F39", name: "Расстройство настроения [аффективное] неуточнённое" },
    historyDays: 1,
    day: (back) => ({ mood: back === 1 ? -1 : 0, sleep: 6.5, energy: 3, tags: ["anxious"] }),
    course: { name: "Кветиапин", dosage: "25 мг", frequency: 1, reason: "Сон", startedDaysAgo: 2 },
  },
  {
    name: "Наталья Морозова",
    birth: [1987, 1, 11],
    anamnesis: "БАР I типа, частые смешанные состояния. Ламотриджин + кветиапин.",
    linkedDaysAgo: 90,
    diagnosis: { code: "F31.6", name: "Биполярное аффективное расстройство, текущий эпизод смешанного характера" },
    historyDays: 45,
    day: (back) => ({
      mood: Math.round(wave(back, 6) * 1.6),
      sleep: 5.5 + (back % 4) * 0.5,
      energy: 2 + (back % 3),
      meds: back <= 6 && back % 2 === 0 ? "no" : back % 5 === 0 ? "partial" : "yes",
      tags: back % 3 === 0 ? ["mixed"] : back % 3 === 1 ? ["irritable"] : ["anxious"],
      note: back === 0 ? "то всё бесит, то хочется плакать, таблетки через раз" : undefined,
    }),
    course: { name: "Кветиапин", dosage: "300 мг", frequency: 1, reason: "Смешанные состояния, сон", startedDaysAgo: 200 },
    encounter: { inDays: 1, status: "planned", type: "visit" },
  },
];

export async function seedRoster(
  prisma: PrismaClient,
  opts: { clinicId: string; doctorId: string; phq9Id: string; ymrsId: string }
) {
  const { clinicId, doctorId, phq9Id, ymrsId } = opts;
  const now = Date.now();
  const today = localToday(TZ);
  const made = [];

  for (const p of ROSTER) {
    const patient = await prisma.patient.create({
      data: {
        clinicId,
        name: p.name,
        birthDate: new Date(Date.UTC(...p.birth)),
        inviteCode: generateInviteCode(),
        anamnesis: p.anamnesis,
        consentAt: new Date(now - p.linkedDaysAgo * DAY),
        consentVersion: "2026-08-27",
        timezone: TZ,
        createdAt: new Date(now - p.linkedDaysAgo * DAY),
      },
    });
    await prisma.careLink.create({
      data: {
        patientId: patient.id,
        doctorId,
        status: "active",
        requestedBy: "patient",
        activatedAt: new Date(now - p.linkedDaysAgo * DAY),
        createdAt: new Date(now - p.linkedDaysAgo * DAY),
      },
    });

    const checkIns = [];
    for (let back = p.historyDays; back >= 0; back--) {
      const d = p.day(back);
      if (!d) continue;
      const date = new Date(now - back * DAY);
      date.setHours(back === 0 ? Math.min(new Date().getHours(), 9) : 9, 10 + (back % 40));
      checkIns.push({
        patientId: patient.id,
        date,
        mood: d.mood,
        sleepHours: d.sleep,
        energyLevel: d.energy,
        medsStatus: d.meds ?? null,
        stateTags: d.tags ? JSON.stringify(d.tags) : null,
        note: d.note ?? null,
      });
    }
    await prisma.checkIn.createMany({ data: checkIns });

    await prisma.medication.create({
      data: {
        patientId: patient.id,
        name: p.course.name,
        dosage: p.course.dosage,
        frequency: p.course.frequency,
        reason: p.course.reason,
        prescriberType: "doctor",
        prescriberDoctorId: doctorId,
        status: "active",
        startedAt: addDays(today, -p.course.startedDaysAgo),
        createdAt: addDays(today, -p.course.startedDaysAgo),
      },
    });

    const scale = async (questionnaireId: string, runs: number[][] | undefined, phq: boolean) => {
      for (const [i, answers] of (runs ?? []).entries()) {
        await prisma.questionnaireResponse.create({
          data: {
            patientId: patient.id,
            questionnaireId,
            score: scoreSum(answers),
            answers: JSON.stringify({ submission: answers, interpretation: phq ? { item9: answers[8] } : {} }),
            completedAt: new Date(now - (runs!.length - 1 - i) * 10 * DAY - DAY),
          },
        });
      }
    };
    await scale(phq9Id, p.phq9, true);
    await scale(ymrsId, p.ymrs, false);

    if (p.encounter) {
      await prisma.encounter.createMany({
        data: {
          patientId: patient.id,
          doctorId,
          date: new Date(now + p.encounter.inDays * DAY),
          type: p.encounter.type,
          status: p.encounter.status,
          complaints: p.encounter.complaints,
          plan: p.encounter.plan,
        },
      });
    }

    await prisma.patientDiagnosis.create({
      data: { patientId: patient.id, code: p.diagnosis.code, name: p.diagnosis.name, primary: true },
    });
    made.push(patient);
  }
  return made;
}
