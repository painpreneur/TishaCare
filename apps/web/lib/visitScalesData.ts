import { prisma, PHQ9_CODE, YMRS_CODE } from "@tishacare/db";
import type { ScaleBase } from "@/lib/visitScales";

/** A stored PHQ-9 response's item answers and whether the doctor entered it. */
export function readPhqAnswers(answers: string): { items: number[] | null; byDoctor: boolean } {
  try {
    const a = JSON.parse(answers) as { submission?: unknown; source?: unknown };
    const items =
      Array.isArray(a.submission) && a.submission.length === 9 && a.submission.every((v) => Number.isInteger(v))
        ? (a.submission as number[])
        : null;
    return { items, byDoctor: a.source === "doctor" };
  } catch {
    return { items: null, byDoctor: false };
  }
}

/** The last results before the visit started: what the visit's scales are compared with. */
export async function loadScaleBase(patientId: string, before: Date): Promise<ScaleBase> {
  const [phq, ymrs, encs] = await Promise.all([
    prisma.questionnaireResponse.findFirst({
      where: { patientId, questionnaire: { code: PHQ9_CODE }, completedAt: { lt: before } },
      orderBy: { completedAt: "desc" },
    }),
    prisma.questionnaireResponse.findFirst({
      where: { patientId, questionnaire: { code: YMRS_CODE }, completedAt: { lt: before } },
      orderBy: { completedAt: "desc" },
    }),
    prisma.encounter.findMany({
      where: {
        patientId,
        status: "done",
        date: { lt: before },
        OR: [{ cgiS: { not: null } }, { ymrsClinician: { not: null } }],
      },
      orderBy: { date: "desc" },
      take: 6,
      select: { date: true, cgiS: true, ymrsClinician: true },
    }),
  ]);
  const p = phq ? readPhqAnswers(phq.answers) : null;
  const lastYmrs = encs.find((e) => e.ymrsClinician !== null);
  return {
    phq: phq && p ? { score: phq.score, date: phq.completedAt.toISOString(), answers: p.items, byDoctor: p.byDoctor } : null,
    ymrsSelf: ymrs ? { score: ymrs.score, date: ymrs.completedAt.toISOString() } : null,
    ymrsClinician: lastYmrs ? { score: lastYmrs.ymrsClinician!, date: lastYmrs.date.toISOString() } : null,
    cgi: encs
      .filter((e) => e.cgiS !== null)
      .slice(0, 3)
      .map((e) => ({ value: e.cgiS!, date: e.date.toISOString() })),
  };
}
