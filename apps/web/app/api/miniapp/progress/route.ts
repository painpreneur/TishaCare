import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@tishacare/db";
import { resolveMiniAppPatient } from "@/lib/telegramAuth";
import { toWellbeingSeries } from "@/lib/wellbeing";
import { buildQuestionnaireSeries } from "@/lib/questionnaireSeries";
import { buildConnections } from "@/lib/connections";
import { buildBalanceHistory } from "@/lib/balanceHistory";
import { buildWeekRhythm } from "@/lib/weekRhythm";
import { buildYearCompare } from "@/lib/yearCompare";
import { buildBaseline } from "@/lib/baseline";
import { pickDefaultRange } from "@/lib/progressRange";

// 0 = all time
const ALLOWED_DAYS = [7, 30, 90, 0];

export async function GET(req: NextRequest) {
  const auth = await resolveMiniAppPatient(req);
  if (!auth) {
    return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  }

  // No (valid) `days` = the client has no manual choice yet: pick the period
  // from check-in density (lib/progressRange.ts) once check-ins are loaded.
  const requested = Number(req.nextUrl.searchParams.get("days"));
  const explicit = req.nextUrl.searchParams.has("days") && ALLOWED_DAYS.includes(requested);

  const [checkIns, responses, unlocks, sleepEntries] = await Promise.all([
    // all check-ins; the wellbeing chart uses the `days` window, "Связи" uses
    // the full history (Pearson needs enough points).
    prisma.checkIn.findMany({
      where: { patientId: auth.patientId },
      orderBy: { date: "asc" },
    }),
    // Questionnaire responses are sparse (weeks apart), so they are not bound by
    // the `days` window — the score chart always shows the full history.
    prisma.questionnaireResponse.findMany({
      where: { patientId: auth.patientId },
      orderBy: { completedAt: "asc" },
      select: {
        score: true,
        completedAt: true,
        answers: true,
        questionnaire: { select: { code: true, title: true } },
      },
    }),
    prisma.patientUnlock.findMany({ where: { patientId: auth.patientId }, select: { code: true } }),
    prisma.sleepEntry.findMany({
      where: { patientId: auth.patientId },
      select: { date: true, hours: true },
    }),
  ]);

  const days = explicit ? requested : pickDefaultRange(checkIns.map((c) => c.date));
  const since = days === 0 ? new Date(0) : new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const intakes = await prisma.medicationIntake.findMany({
    // Daily tablets only; depot injections aren't a per-day signal.
    where: { patientId: auth.patientId, scheduledFor: { gte: since }, medication: { form: "oral" } },
    select: { medicationId: true, scheduledFor: true, status: true },
  });

  const unlockedCodes = unlocks.map((u) => u.code);

  return NextResponse.json({
    days,
    series: toWellbeingSeries(
      checkIns.filter((c) => c.date >= since),
      sleepEntries.filter((s) => s.date >= since),
      intakes,
    ),
    questionnaires: buildQuestionnaireSeries(responses),
    unlocks: unlockedCodes,
    connections: unlockedCodes.includes("connections") ? buildConnections(checkIns) : null,
    balanceHistory: unlockedCodes.includes("balance") ? buildBalanceHistory(responses) : null,
    weekRhythm: unlockedCodes.includes("rhythm") ? buildWeekRhythm(checkIns) : null,
    yearCompare: unlockedCodes.includes("year") ? buildYearCompare(checkIns) : null,
    baseline: unlockedCodes.includes("baseline") ? buildBaseline(responses) : null,
  });
}
