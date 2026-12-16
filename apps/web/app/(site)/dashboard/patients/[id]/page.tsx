import Link from "next/link";
import { notFound } from "next/navigation";
import {
  prisma,
  BECK_CODE,
  BECK_MAX_SCORE,
  MDQ_CODE,
  MDQ_MAX_SCORE,
  PHQ9_CODE,
  YMRS_CODE,
  COGNITIVE_TEST_CODE,
  CATEGORY_LABELS,
  CognitiveCategory,
  CognitiveTestInterpretation,
} from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { describeResponse, QUESTIONNAIRE_MAX_SCORE } from "@/lib/questionnaireInterpret";
import { DOCTOR_VISIBLE_STATUSES } from "@/lib/careLink";
import { patientAccessWhere } from "@/lib/patientAccess";
import { clinicLicenseInactive } from "@/lib/license";
import { pearsonCorrelation, describeCorrelation } from "@/lib/correlation";
import EditAnamnesis from "@/components/EditAnamnesis";
import AddEncounter from "@/components/AddEncounter";
import PlannedEncounters from "@/components/PlannedEncounters";
import StartVisitButton from "@/components/StartVisitButton";
import DoctorPatientMessages from "@/components/DoctorPatientMessages";
import PrescribeMedication from "@/components/PrescribeMedication";
import DoctorMedControls from "@/components/DoctorMedControls";
import DoctorUnlinkPatient from "@/components/DoctorUnlinkPatient";
import CollapsiblePanel from "@/components/CollapsiblePanel";
import PanelsToggleAll from "@/components/PanelsToggleAll";
import { ENCOUNTER_FIELDS, ENCOUNTER_FIELD_LABEL, ENCOUNTER_TYPE_LABEL } from "@/lib/encounter";
import { reasonTail } from "@/lib/visitTherapy";
import { MED_STATUS_LABEL, PRESCRIBER_LABEL, tagsToLabels, isPoorlyTolerated } from "@/lib/medication";
import QuestionnaireScoreChart from "@/components/QuestionnaireScoreChart";
import CognitiveCategoryChart from "@/components/CognitiveCategoryChart";
import WellbeingChart, { type CoverBand } from "@/components/WellbeingChart";
import { toWellbeingSeries } from "@/lib/wellbeing";
import { supportersForDoctor } from "@/lib/supportLink";
import { describeAlerts } from "@/lib/supportScope";
import { intakeStats } from "@/lib/intakes";
import {
  medScheduleLabel,
  formatDay,
  localToday,
  addDays,
  syncTitrationDoses,
  readSteps,
  titrationLabel,
  parseDay,
} from "@tishacare/db";
import {
  injectionDays,
  coveragePeriods,
  coverageSummary,
  coverageNow,
  coverageNowLabel,
  graceDays,
} from "@/lib/depotCoverage";
import { buildPatientInsights } from "@/lib/insights";
import { assessPatient } from "@/lib/triage";
import DoseGridView from "@/components/DoseGridView";
import { doctorDamLine } from "@/lib/gamification";
import { medsToNumber } from "@/lib/checkin";
import { parseEmotions, emotionLabels } from "@/lib/thoughts";

const COGNITIVE_CATEGORY_COLORS: Record<CognitiveCategory, string> = {
  memory: "#4f6bfe",
  attention: "#22b8b0",
  thinking: "#f2a93b",
  spatial: "#a35fe0",
  speech: "#e0607a",
  regulation: "#4caf6b",
  state: "#6b7280",
};

function formatShortDate(date: Date): string {
  return date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export default async function PatientPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { focus?: string };
}) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

  const licenseInactive = clinicLicenseInactive(doctor);

  // Titrated courses show the dose of today's step even if no cron ran yet.
  await syncTitrationDoses(prisma, { patientId: params.id });

  const patient = await prisma.patient.findFirst({
    where: { id: params.id, ...patientAccessWhere(doctor) },
    include: {
      diagnoses: { orderBy: { position: "asc" }, select: { code: true, name: true, primary: true } },
      careLinks: {
        where: { doctorId: doctor.id, status: { in: [...DOCTOR_VISIBLE_STATUSES] } },
        select: { id: true },
      },
      checkIns: { orderBy: { date: "asc" } },
      sleepEntries: { select: { date: true, hours: true } },
      medicationIntakes: {
        select: { medicationId: true, scheduledFor: true, status: true, respondedAt: true },
        orderBy: { scheduledFor: "asc" },
      },
      doctorNotes: {
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { doctor: { select: { name: true } } },
      },
      responses: { include: { questionnaire: true }, orderBy: { completedAt: "desc" } },
      medications: {
        orderBy: [{ status: "asc" }, { startedAt: "desc" }],
        include: {
          reports: { orderBy: { date: "desc" } },
          prescriberDoctor: { select: { name: true } },
          changes: {
            orderBy: { createdAt: "desc" },
            take: 3,
            include: { encounter: { select: { id: true, date: true } } },
          },
        },
      },
      thoughts: { orderBy: { createdAt: "desc" }, take: 20 },
      encounters: { include: { doctor: { select: { name: true } } }, orderBy: { date: "desc" } },
      _count: { select: { thoughts: true, doctorNotes: true } },
    },
  });

  if (!patient) notFound();

  const cognitiveResponse = patient.responses.find((r) => r.questionnaire.code === COGNITIVE_TEST_CODE);
  let cognitiveInterpretation: CognitiveTestInterpretation | null = null;
  if (cognitiveResponse) {
    try {
      cognitiveInterpretation = (JSON.parse(cognitiveResponse.answers) as { interpretation: CognitiveTestInterpretation })
        .interpretation;
    } catch {
      cognitiveInterpretation = null;
    }
  }

  // Chart and adherence numbers are about daily tablets; depot injections have
  // their own line on the course.
  const depotIds = new Set(patient.medications.filter((m) => m.form === "depot").map((m) => m.id));
  const oralIntakes = patient.medicationIntakes.filter((i) => !depotIds.has(i.medicationId));
  const wellbeingSeries = toWellbeingSeries(patient.checkIns, patient.sleepEntries, oralIntakes);

  // Depot coverage per course: marked injections -> covered / grace / gap days.
  const today = localToday(patient.timezone);
  const depotCoverage = new Map(
    patient.medications
      .filter((m) => m.form === "depot" && m.intervalDays)
      .map((m) => {
        const injections = injectionDays(patient.medicationIntakes, m.id, patient.timezone);
        const until = m.endedAt ? localToday(patient.timezone, m.endedAt) : addDays(today, 1);
        const periods = coveragePeriods(injections, m.intervalDays!, graceDays(m), until);
        return [
          m.id,
          {
            injections,
            periods,
            summary: coverageSummary(periods, addDays(today, -89), addDays(today, 1)),
            now: m.status === "active" ? coverageNow(m, injections, today) : null,
          },
        ] as const;
      })
  );
  // Dose-step changes of titrated courses, as marks on the chart.
  const doseMarkers = patient.medications
    .filter((m) => m.status === "active")
    .flatMap((m) =>
      (readSteps(m.titrationSteps) ?? [])
        .slice(1)
        .filter((s) => (parseDay(s.from)?.getTime() ?? Infinity) <= today.getTime())
        .map((s) => ({ day: s.from, label: s.dosage, title: `${m.name}: ${s.dosage} с ${formatDay(parseDay(s.from)!)}` }))
    );
  // The chart shows one band: the first active depot course with marks.
  const chartDepot = patient.medications.find(
    (m) => m.status === "active" && (depotCoverage.get(m.id)?.periods.length ?? 0) > 0
  );
  const chartCoverage: CoverBand[] = chartDepot
    ? depotCoverage.get(chartDepot.id)!.periods.map((p) => ({
        from: p.from.toISOString().slice(0, 10),
        to: p.to.toISOString().slice(0, 10),
        kind: p.kind,
      }))
    : [];
  const insights = buildPatientInsights(patient.checkIns, patient.responses);
  const damLine = doctorDamLine(patient.checkIns, patient.responses);

  // Same triage read as the dashboard "Требуют внимания" block, shown here at
  // the top of the record so the reason a patient was surfaced is on the page.
  const triage = assessPatient({
    checkIns: patient.checkIns,
    responses: patient.responses,
    medications: patient.medications
      .filter((m) => m.status === "active")
      .map((m) => ({ ...m, injections: depotCoverage.get(m.id)?.injections })),
    intakes: oralIntakes,
    timezone: patient.timezone,
  });

  // Per-course intake numbers for the last 30 days (bot / Mini App answers).
  const intakeSince = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const intakeStatsByMed = new Map(
    patient.medications.map((m) => [
      m.id,
      intakeStats(
        patient.medicationIntakes.filter(
          (i) => i.medicationId === m.id && i.scheduledFor.getTime() >= intakeSince
        )
      ),
    ])
  );

  const activeMedList = patient.medications.filter((m) => m.status === "active");
  const stoppedMedList = patient.medications.filter((m) => m.status !== "active");
  const renderMed = (m: (typeof patient.medications)[number]) => {
    const poorlyTolerated = m.reports.some((r) => isPoorlyTolerated(r.tolerability));
    return (
      <li key={m.id}>
        <div className="encounter-head">
          <strong>
            {m.name}, {m.dosage}, {medScheduleLabel(m)}
          </strong>
          <span className={`badge ${m.status === "active" ? "ok" : "warn"}`}>
            {MED_STATUS_LABEL[m.status as keyof typeof MED_STATUS_LABEL] ?? m.status}
          </span>
        </div>
        <p className="encounter-field">
          <span className="encounter-field-label">
            с {new Date(m.startedAt).toLocaleDateString("ru-RU")}
            {m.endedAt ? ` по ${new Date(m.endedAt).toLocaleDateString("ru-RU")}` : ", по настоящее время"}
          </span>
          {" · "}
          {PRESCRIBER_LABEL[m.prescriberType] ?? m.prescriberType}
          {m.prescriberDoctor && ` (${m.prescriberDoctor.name})`}
          {m.reason && ` · ${m.reason}`}
        </p>
        {m.status === "active" && (() => {
          const steps = readSteps(m.titrationSteps);
          return steps ? (
            <p className="encounter-field">
              <span className="encounter-field-label">Титрация:</span> {titrationLabel(steps, today)}
            </p>
          ) : null;
        })()}
        {m.form === "depot" && (() => {
          const cov = depotCoverage.get(m.id);
          const last = cov?.injections.at(-1);
          return (
            <>
              <p className="encounter-field">
                <span className="encounter-field-label">Уколы:</span>{" "}
                {last ? `последний ${formatDay(last)}` : "отметок пока нет"}
                {m.status === "active" && m.nextDoseOn && ` · следующий ${formatDay(m.nextDoseOn)}`}
                {` · допуск ${graceDays(m)} дн.`}
              </p>
              {cov?.now && (
                <p
                  className="encounter-field"
                  style={cov.now.kind === "gap" ? { color: "#d64545" } : undefined}
                  title="Считается от последней отметки «укол сделан»: до плановой даты следующего, затем окно допуска. Перенос даты пациентом покрытие не продлевает."
                >
                  <span className="encounter-field-label">Покрытие:</span> {coverageNowLabel(cov.now)}
                </p>
              )}
              {cov?.summary && (
                <p className="encounter-field">
                  <span className="encounter-field-label">За {cov.summary.totalDays} дн. с отметками:</span>{" "}
                  под действием укола {cov.summary.pct}% дней
                  {cov.summary.gapDays > 0 ? `, перерыв ${cov.summary.gapDays} дн.` : ", перерывов нет"}
                </p>
              )}
            </>
          );
        })()}
        {m.form !== "depot" && (() => {
          const st = intakeStatsByMed.get(m.id);
          if (!st || st.total === 0) return null;
          return (
            <p
              className="encounter-field"
              title="«Принято» считается только по отмеченным приёмам. «Отмечено» показывает, насколько этой цифре можно доверять."
            >
              <span className="encounter-field-label">Приём за 30 дней:</span>{" "}
              {st.takenPct != null ? `принято ${st.takenPct}%` : "нет отметок"}
              {" · "}отмечено {st.answeredPct}% приёмов ({st.taken + st.skipped} из {st.total})
              {st.skipped > 0 && `, пропущено ${st.skipped}`}
            </p>
          );
        })()}
        {m.status !== "active" && m.stopReason && (
          <p className="encounter-field">
            <span className="encounter-field-label">Причина отмены:</span> {m.stopReason}
          </p>
        )}
        {m.changes.map((c) => (
          <p key={c.id} className="encounter-field">
            <span className="encounter-field-label">
              На приёме{" "}
              <Link href={`/dashboard/patients/${patient.id}/encounters/${c.encounter.id}`}>
                {c.encounter.date.toLocaleDateString("ru-RU")}
              </Link>
              :
            </span>{" "}
            {c.summary}
            {c.reason && <span className="visit-muted">{reasonTail(c.reason)}</span>}
          </p>
        ))}
        {!licenseInactive && (
          <DoctorMedControls
            patientId={patient.id}
            medId={m.id}
            status={m.status}
            med={{
              name: m.name,
              dosage: m.dosage,
              reason: m.reason,
              form: m.form,
              frequency: m.frequency,
              intervalDays: m.intervalDays,
              nextDoseOn: m.nextDoseOn ? m.nextDoseOn.toISOString().slice(0, 10) : null,
              depotGraceDays: m.depotGraceDays,
              titrationSteps: readSteps(m.titrationSteps),
            }}
          />
        )}
        {poorlyTolerated && (
          <p className="encounter-field" style={{ color: "#d64545" }}>
            ⚠ Пациент отмечает плохую переносимость
          </p>
        )}
        {m.reports.length > 0 && (
          <div style={{ marginTop: 4 }}>
            {m.reports.map((r) => (
              <p key={r.id} className="encounter-field">
                <span className="encounter-field-label">
                  {new Date(r.date).toLocaleDateString("ru-RU")}:
                </span>{" "}
                переносимость {r.tolerability ?? "?"}/5, польза {r.perceivedBenefit ?? "?"}/5
                {tagsToLabels(r.sideEffectTags).length > 0 &&
                  ` · ${tagsToLabels(r.sideEffectTags).join(", ")}`}
                {r.sideEffects && ` · ${r.sideEffects}`}
                {r.note && ` · ${r.note}`}
              </p>
            ))}
          </div>
        )}
      </li>
    );
  };

  // A dashboard attention card can deep-link with ?focus=<panelId> so the
  // relevant block opens straight away (see FOCUS_BY_FLAG on the dashboard).
  const focusPanel = searchParams.focus ?? null;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const plannedEncounters = patient.encounters
    .filter((e) => e.status === "planned")
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const doneEncounters = patient.encounters.filter((e) => e.status === "done");
  // A visit running in visit mode (see /visit/[encId]); at most one per doctor.
  const runningVisit = patient.encounters.find((e) => e.status === "in_progress") ?? null;

  const medsNum = (c: { medsStatus: string | null }) => medsToNumber(c.medsStatus);
  const medsVsMood = pearsonCorrelation(
    patient.checkIns.filter((c) => medsNum(c) !== null).map((c) => [medsNum(c) as number, c.mood])
  );
  const medsVsEnergy = pearsonCorrelation(
    patient.checkIns
      .filter((c) => medsNum(c) !== null && c.energyLevel !== null)
      .map((c) => [medsNum(c) as number, c.energyLevel as number])
  );
  const medsVsSleep = pearsonCorrelation(
    patient.checkIns
      .filter((c) => medsNum(c) !== null && c.sleepHours !== null)
      .map((c) => [medsNum(c) as number, c.sleepHours as number])
  );
  const medsCorrelations = [
    { label: "настроением", result: medsVsMood },
    { label: "энергией", result: medsVsEnergy },
    { label: "сном", result: medsVsSleep },
  ].filter((c): c is { label: string; result: NonNullable<typeof c.result> } => c.result !== null);

  const responsesAsc = [...patient.responses].sort(
    (a, b) => a.completedAt.getTime() - b.completedAt.getTime()
  );

  const beckSeries = responsesAsc
    .filter((r) => r.questionnaire.code === BECK_CODE)
    .map((r) => ({ date: formatShortDate(r.completedAt), score: r.score, t: new Date(r.completedAt).getTime() }));

  const mdqSeries = responsesAsc
    .filter((r) => r.questionnaire.code === MDQ_CODE)
    .map((r) => ({ date: formatShortDate(r.completedAt), score: r.score, t: new Date(r.completedAt).getTime() }));

  const phq9Series = responsesAsc
    .filter((r) => r.questionnaire.code === PHQ9_CODE)
    .map((r) => ({ date: formatShortDate(r.completedAt), score: r.score, t: new Date(r.completedAt).getTime() }));

  const ymrsSeries = responsesAsc
    .filter((r) => r.questionnaire.code === YMRS_CODE)
    .map((r) => ({ date: formatShortDate(r.completedAt), score: r.score, t: new Date(r.completedAt).getTime() }));

  const cognitiveCategorySeries = responsesAsc
    .filter((r) => r.questionnaire.code === COGNITIVE_TEST_CODE)
    .map((r) => {
      const point: Record<string, string | number> = { date: formatShortDate(r.completedAt) };
      try {
        const { interpretation } = JSON.parse(r.answers) as { interpretation: CognitiveTestInterpretation };
        interpretation.categories.forEach((c) => {
          point[c.category] = Math.round((c.raw / c.max) * 100);
        });
      } catch {
        // legacy/malformed entry — skip category breakdown for this point
      }
      return point;
    });

  const cognitiveChartSeries = (Object.keys(CATEGORY_LABELS) as CognitiveCategory[]).map((key) => ({
    key,
    label: CATEGORY_LABELS[key],
    color: COGNITIVE_CATEGORY_COLORS[key],
  }));

  const hasScaleCharts =
    beckSeries.length > 0 ||
    mdqSeries.length > 0 ||
    phq9Series.length > 0 ||
    ymrsSeries.length > 0 ||
    cognitiveCategorySeries.length > 0;

  // ----- overview chips + collapsed-panel summaries -----
  const fmtD = (d: Date) => new Date(d).toLocaleDateString("ru-RU");

  const lastCheckIn = patient.checkIns.length
    ? patient.checkIns[patient.checkIns.length - 1].date
    : null;
  const checkInAge = (() => {
    if (!lastCheckIn) return "нет";
    const days = Math.floor(
      (startOfToday.getTime() - new Date(lastCheckIn).setHours(0, 0, 0, 0)) / 86400000
    );
    if (days <= 0) return "сегодня";
    if (days === 1) return "вчера";
    return `${days} дн назад`;
  })();

  const activeMeds = patient.medications.filter((m) => m.status === "active").length;
  const poorlyToleratedNames = patient.medications
    .filter((m) => m.reports.some((r) => isPoorlyTolerated(r.tolerability)))
    .map((m) => m.name);
  const nextPlanned = plannedEncounters[0] ?? null;
  const unreadNotes = patient.doctorNotes.filter((n) => !n.readAt).length;

  const overviewChips: { label: string; value: string; tone?: "warn" | "accent" }[] = [
    { label: "Последний чек-ин", value: checkInAge },
  ];
  if (patient.medications.length > 0) {
    overviewChips.push({ label: "Активных препаратов", value: String(activeMeds) });
  }
  if (poorlyToleratedNames.length > 0) {
    overviewChips.push({
      label: "Плохая переносимость",
      value: poorlyToleratedNames.join(", "),
      tone: "warn",
    });
  }
  if (nextPlanned) {
    overviewChips.push({ label: "Ближайший приём", value: fmtD(nextPlanned.date), tone: "accent" });
  }
  if (unreadNotes > 0) {
    overviewChips.push({ label: "Не прочитано пациентом", value: String(unreadNotes), tone: "warn" });
  }

  const scaleNames = [
    beckSeries.length > 0 && "Бек",
    phq9Series.length > 0 && "PHQ-9",
    mdqSeries.length > 0 && "MDQ",
    ymrsSeries.length > 0 && "YMRS",
    cognitiveCategorySeries.length > 0 && "когнитивный",
  ].filter(Boolean) as string[];

  const responsesSummary =
    patient.responses.length === 0
      ? "ещё не проходились"
      : `${patient.responses.length} пройдено · последний ${fmtD(patient.responses[0].completedAt)}`;

  const worstCognitive = cognitiveInterpretation?.categories.find(
    (c) => !["Норма", "Выше нормы"].includes(c.level)
  );
  const cognitiveSummary = cognitiveResponse
    ? `${fmtD(cognitiveResponse.completedAt)} · ${worstCognitive ? `${worstCognitive.label.toLowerCase()} — ${worstCognitive.level.toLowerCase()}` : "все категории в норме"}`
    : "";
  const cognitiveTone = worstCognitive ? ("warn" as const) : undefined;

  const medsCorrSummary = medsCorrelations.length
    ? `приём ↔ ${medsCorrelations[0].label}: ${describeCorrelation(medsCorrelations[0].result.r)} связь`
    : "";

  const primaryDx = patient.diagnoses.find((d) => d.primary) ?? patient.diagnoses[0] ?? null;
  const dxCodes = patient.diagnoses.map((d) => d.code).join(", ");
  const anamnesisSummary = [
    dxCodes || null,
    patient.anamnesisUpdatedAt
      ? `обновлён ${fmtD(patient.anamnesisUpdatedAt)}`
      : patient.anamnesis || dxCodes
        ? "заполнен"
        : "не заполнен",
  ]
    .filter(Boolean)
    .join(" · ");

  const medsSummary =
    patient.medications.length === 0
      ? "не назначены"
      : `${activeMeds} активных${poorlyToleratedNames.length ? " · ⚠ переносимость" : ""}`;

  const encSummary =
    [
      runningVisit ? "идёт приём" : null,
      nextPlanned ? `ближайший ${fmtD(nextPlanned.date)}` : null,
      doneEncounters.length ? `${doneEncounters.length} в истории` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "нет записей";

  // «Близкие»: only when the patient chose to share it (null otherwise).
  const supporters = await supportersForDoctor(patient.id);
  const lastAsk = supporters
    ?.map((sp) => sp.supportRequestedAt)
    .filter((d): d is Date => d != null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const supportersSummary = supporters
    ? supporters.length === 0
      ? "никого"
      : [supporters.map((sp) => sp.label).join(", "), lastAsk && `просил(а) о поддержке ${lastAsk.toLocaleDateString("ru-RU")}`]
          .filter(Boolean)
          .join(" · ")
    : "";

  const messagesSummary =
    patient._count.doctorNotes === 0
      ? "нет сообщений"
      : unreadNotes > 0
        ? `${unreadNotes} не прочитано · всего ${patient._count.doctorNotes}`
        : `всего ${patient._count.doctorNotes}`;

  const thoughtsSummary =
    patient._count.thoughts === 0
      ? "записей нет"
      : `${patient._count.thoughts} в дневнике · последняя ${fmtD(patient.thoughts[0].createdAt)}`;

  return (
    <div className="page page--patient">
      <Link href="/dashboard" className="back-link">
        ← Все пациенты
      </Link>
      <div className="page-header">
        <h2>{patient.name}</h2>
        <div className="page-header-actions">
          <PanelsToggleAll />
          <Link
            href={`/dashboard/patients/${patient.id}/export`}
            target="_blank"
            className="link-btn"
          >
            Выгрузить карту
          </Link>
          {patient.careLinks[0] && (
            <DoctorUnlinkPatient linkId={patient.careLinks[0].id} patientName={patient.name} />
          )}
        </div>
      </div>
      {primaryDx && (
        <p className="dx-header">
          <span className="dx-code">{primaryDx.code}</span> {primaryDx.name}
        </p>
      )}
      {damLine && (
        <p className="hint" style={{ marginTop: -6 }}>
          {damLine}
        </p>
      )}

      <div className="patient-record-grid">
        <div className="patient-record-grid__col">
          <section className="panel panel--pinned">
            <h3>Обзор</h3>

            {triage.flags.length > 0 && (
              <div className="triage-callout">
                <h4>Требуют внимания</h4>
                <ul>
                  {triage.flags.map((f) => (
                    <li key={f.kind}>
                      {f.label}
                      {f.grid && <DoseGridView grid={f.grid} />}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="chip-row">
              {overviewChips.map((c) => (
                <span
                  key={c.label}
                  className={`chip${c.tone ? ` chip--${c.tone}` : ""}`}
                >
                  {c.label} <b>{c.value}</b>
                </span>
              ))}
            </div>

            <div style={{ marginTop: 14 }}>
              <WellbeingChart
                data={wellbeingSeries}
                periodPicker
                coverage={chartCoverage}
                coverageName={chartDepot?.name}
                markers={doseMarkers}
              />
            </div>

            {medsCorrelations.length > 0 && (
              <div className="chart-block" style={{ marginTop: 20 }}>
                <h4 className="chart-subtitle">Связь приёма препаратов с самочувствием</h4>
                <ul className="correlation-list">
                  {medsCorrelations.map(({ label, result }) => (
                    <li key={label}>
                      Приём препаратов ↔ {label}: r = {result.r.toFixed(2)} ({describeCorrelation(result.r)} связь), n ={" "}
                      {result.n} {result.n === 1 ? "день" : "дней"}
                    </li>
                  ))}
                </ul>
                <p className="hint">
                  Корреляция рассчитана по самоотчётам пациента и носит описательный характер: она не доказывает
                  причинно-следственную связь и не заменяет клиническую оценку.
                </p>
              </div>
            )}

            {insights.length > 0 && (
              <div className="chart-block" style={{ marginTop: medsCorrelations.length > 0 ? 4 : 20 }}>
                <h4 className="chart-subtitle">Выводы по данным</h4>
                <ul className="correlation-list">
                  {insights.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <p className="hint">
                  Это описательные наблюдения по самоотчётам пациента за последние одну-две недели, не диагноз и
                  не замена клинической оценке.
                </p>
              </div>
            )}
          </section>

          <p className="zone-label">Наблюдение</p>

          {hasScaleCharts && (
            <CollapsiblePanel
              id="scales"
              title="Динамика по шкалам"
              defaultOpen
              forceOpen={focusPanel === "scales"}
              summary={scaleNames.join(" · ")}
              count={scaleNames.length}
            >
              {beckSeries.length > 0 && (
                <div className="chart-block">
                  <h4 className="chart-subtitle">Шкала депрессии Бека</h4>
                  <QuestionnaireScoreChart
                    data={beckSeries}
                    domain={[0, BECK_MAX_SCORE]}
                    thresholds={[9, 15, 19, 29]}
                    color="#4f6bfe"
                  />
                  {beckSeries.length < 2 && (
                    <p className="hint">Динамика появится после повторного прохождения опросника.</p>
                  )}
                </div>
              )}
              {phq9Series.length > 0 && (
                <div className="chart-block">
                  <h4 className="chart-subtitle">PHQ-9 (депрессия)</h4>
                  <QuestionnaireScoreChart
                    data={phq9Series}
                    domain={[0, QUESTIONNAIRE_MAX_SCORE[PHQ9_CODE]]}
                    thresholds={[4, 9, 14, 19]}
                    color="#4f6bfe"
                  />
                  {phq9Series.length < 2 && (
                    <p className="hint">Динамика появится после повторного прохождения опросника.</p>
                  )}
                </div>
              )}
              {mdqSeries.length > 0 && (
                <div className="chart-block">
                  <h4 className="chart-subtitle">MDQ</h4>
                  <QuestionnaireScoreChart data={mdqSeries} domain={[0, MDQ_MAX_SCORE]} thresholds={[7]} color="#e0607a" />
                  {mdqSeries.length < 2 && (
                    <p className="hint">Динамика появится после повторного прохождения опросника.</p>
                  )}
                </div>
              )}
              {ymrsSeries.length > 0 && (
                <div className="chart-block">
                  <h4 className="chart-subtitle">YMRS (подъём настроения)</h4>
                  <QuestionnaireScoreChart
                    data={ymrsSeries}
                    domain={[0, QUESTIONNAIRE_MAX_SCORE[YMRS_CODE]]}
                    thresholds={[7, 14, 25]}
                    color="#e0607a"
                  />
                  {ymrsSeries.length < 2 && (
                    <p className="hint">Динамика появится после повторного прохождения опросника.</p>
                  )}
                </div>
              )}
              {cognitiveCategorySeries.length > 0 && (
                <div className="chart-block">
                  <h4 className="chart-subtitle">Когнитивный тест: по категориям</h4>
                  <CognitiveCategoryChart data={cognitiveCategorySeries} series={cognitiveChartSeries} />
                  {cognitiveCategorySeries.length < 2 && (
                    <p className="hint">Динамика появится после повторного прохождения опросника.</p>
                  )}
                </div>
              )}
            </CollapsiblePanel>
          )}

          <CollapsiblePanel
            id="responses"
            title="Результаты опросников"
            defaultOpen
            forceOpen={focusPanel === "responses"}
            summary={responsesSummary}
            count={patient.responses.length}
          >
            {patient.responses.length === 0 ? (
              <p className="empty">Опросники ещё не проходились</p>
            ) : (
              <div className="table-scroll">
                <table className="responses">
                  <thead>
                    <tr>
                      <th>Опросник</th>
                      <th>Балл</th>
                      <th>Интерпретация</th>
                      <th>Дата</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patient.responses.map((r) => (
                      <tr key={r.id}>
                        <td>{r.questionnaire.title}</td>
                        <td>
                          {r.score}
                          {QUESTIONNAIRE_MAX_SCORE[r.questionnaire.code] != null && ` / ${QUESTIONNAIRE_MAX_SCORE[r.questionnaire.code]}`}
                        </td>
                        <td>{describeResponse(r.questionnaire.code, r.score, r.answers)}</td>
                        <td>{new Date(r.completedAt).toLocaleDateString("ru-RU")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsiblePanel>

          {cognitiveInterpretation && (
            <CollapsiblePanel
              id="cognitive"
              title="Когнитивный тест: последний результат"
              forceOpen={focusPanel === "cognitive"}
              summary={cognitiveSummary}
              count={cognitiveInterpretation.categories.length}
              countTone={cognitiveTone}
            >
              <div className="table-scroll">
                <table className="responses">
                  <thead>
                    <tr>
                      <th>Категория</th>
                      <th>Балл</th>
                      <th>Уровень</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cognitiveInterpretation.categories.map((c) => (
                      <tr key={c.category}>
                        <td>{c.label}</td>
                        <td>
                          {c.raw}/{c.max}
                        </td>
                        <td>
                          <span className={`badge ${["Норма", "Выше нормы"].includes(c.level) ? "ok" : "warn"}`}>
                            {c.level}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint" style={{ marginTop: 12 }}>
                {cognitiveInterpretation.disclaimer}
              </p>
            </CollapsiblePanel>
          )}
        </div>

        <div className="patient-record-grid__col">
          <p className="zone-label">Ведение</p>

          <CollapsiblePanel
            id="anamnesis"
            title="Анамнез"
            forceOpen={focusPanel === "anamnesis"}
            summary={anamnesisSummary}
          >
            <EditAnamnesis
              patientId={patient.id}
              anamnesis={patient.anamnesis}
              birthDate={patient.birthDate ? patient.birthDate.toISOString().slice(0, 10) : null}
              diagnoses={patient.diagnoses}
              readOnly={licenseInactive}
            />
            {patient.resources && (
              <div style={{ marginTop: 12 }}>
                <span className="encounter-field-label">Ресурсы и цели (с приёмов)</span>
                <p className="encounter-field" style={{ whiteSpace: "pre-line" }}>
                  {patient.resources}
                </p>
              </div>
            )}
            {patient.anamnesisUpdatedAt && (
              <p className="empty" style={{ marginTop: 8 }}>
                Обновлено {new Date(patient.anamnesisUpdatedAt).toLocaleDateString("ru-RU")}
              </p>
            )}
            <p className="empty" style={{ marginTop: 12 }}>
              Код подключения пациента: <strong>{patient.inviteCode}</strong>
            </p>
          </CollapsiblePanel>

          <CollapsiblePanel
            id="medications"
            title="Медикаменты"
            forceOpen={focusPanel === "medications"}
            summary={medsSummary}
            count={activeMedList.length}
            countTone={poorlyToleratedNames.length > 0 ? "warn" : undefined}
          >
            {!licenseInactive && <PrescribeMedication patientId={patient.id} />}
            {patient.medications.length === 0 ? (
              <p className="empty" style={{ marginTop: 12 }}>Медикаменты не назначены</p>
            ) : (
              <>
                {activeMedList.length > 0 && (
                  <ul className="encounter-list">{activeMedList.map(renderMed)}</ul>
                )}
                {stoppedMedList.length > 0 && (
                  // Stopped courses stay out of the way until the doctor needs them.
                  <details className="stopped-meds">
                    <summary>Отменённые ({stoppedMedList.length})</summary>
                    <ul className="encounter-list">{stoppedMedList.map(renderMed)}</ul>
                  </details>
                )}
              </>
            )}
          </CollapsiblePanel>

          <CollapsiblePanel
            id="encounters"
            title="Приёмы и встречи"
            forceOpen={focusPanel === "encounters"}
            summary={encSummary}
            count={patient.encounters.length}
          >
            {runningVisit ? (
              <div className="visit-running">
                <span>
                  Идёт приём с{" "}
                  {(runningVisit.startedAt ?? runningVisit.date).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                  {runningVisit.doctorId !== doctor.id && ` · ведёт ${runningVisit.doctor.name}`}
                </span>
                {runningVisit.doctorId === doctor.id && (
                  <Link href={`/dashboard/patients/${patient.id}/visit/${runningVisit.id}`} className="visit-btn visit-btn-primary">
                    Продолжить приём
                  </Link>
                )}
              </div>
            ) : (
              !licenseInactive && (
                <div style={{ marginBottom: 10 }}>
                  <StartVisitButton patientId={patient.id} label="Начать приём сейчас" className="visit-btn visit-btn-primary" />
                </div>
              )
            )}
            {!licenseInactive && <AddEncounter patientId={patient.id} />}

            {plannedEncounters.length > 0 && (
              <>
                <h4 className="chart-subtitle" style={{ marginTop: 16 }}>Запланировано</h4>
                <PlannedEncounters
                  patientId={patient.id}
                  canStart={!licenseInactive && !runningVisit}
                  items={plannedEncounters.map((e) => ({
                    id: e.id,
                    date: e.date.toISOString(),
                    type: e.type,
                    overdue: e.date.getTime() < startOfToday.getTime(),
                  }))}
                />
              </>
            )}

            {doneEncounters.length === 0 ? (
              <p className="empty" style={{ marginTop: 12 }}>Записей пока нет</p>
            ) : (
              <ul className="encounter-list">
                {doneEncounters.map((e) => (
                  <li key={e.id}>
                    <div className="encounter-head">
                      <strong>{ENCOUNTER_TYPE_LABEL[e.type as keyof typeof ENCOUNTER_TYPE_LABEL] ?? e.type}</strong>
                      <span className="thought-date">
                        {new Date(e.date).toLocaleDateString("ru-RU")} · {e.doctor.name}
                        {" · "}
                        <Link href={`/dashboard/patients/${patient.id}/encounters/${e.id}`}>Открыть</Link>
                      </span>
                    </div>
                    {ENCOUNTER_FIELDS.every((f) => !e[f]) && !e.anamnesisUpdate && !e.therapy && !e.somatic && !e.resources && !e.scales && (
                      <p className="encounter-field" style={{ color: "#a5641a" }}>Протокол не заполнен</p>
                    )}
                    {ENCOUNTER_FIELDS.map((f) =>
                      e[f] ? (
                        <p key={f} className="encounter-field">
                          <span className="encounter-field-label">{ENCOUNTER_FIELD_LABEL[f]}:</span> {e[f]}
                        </p>
                      ) : null
                    )}
                    {e.therapy && (
                      <p className="encounter-field" style={{ whiteSpace: "pre-line" }}>
                        <span className="encounter-field-label">Терапия:</span> {e.therapy}
                      </p>
                    )}
                    {e.somatic && (
                      <p className="encounter-field">
                        <span className="encounter-field-label">Соматика и побочные:</span> {e.somatic}
                      </p>
                    )}
                    {e.scales && (
                      <p className="encounter-field" style={{ whiteSpace: "pre-line" }}>
                        <span className="encounter-field-label">Шкалы:</span> {e.scales}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CollapsiblePanel>

          <CollapsiblePanel
            id="messages"
            title="Сообщения пациенту"
            forceOpen={focusPanel === "messages"}
            summary={messagesSummary}
            count={patient._count.doctorNotes}
            countTone={unreadNotes > 0 ? "warn" : undefined}
          >
            <DoctorPatientMessages
              patientId={patient.id}
              canSend={!licenseInactive}
              notes={patient.doctorNotes.map((n) => ({
                id: n.id,
                body: n.body,
                doctorName: n.doctor.name,
                createdAt: n.createdAt.toISOString(),
                readAt: n.readAt ? n.readAt.toISOString() : null,
              }))}
            />
          </CollapsiblePanel>

          {supporters && (
            <CollapsiblePanel
              id="supporters"
              title="Близкие"
              forceOpen={focusPanel === "supporters"}
              summary={supportersSummary}
              count={supporters.length}
            >
              {supporters.length === 0 ? (
                <p className="empty">Пациент пока никого не подключил</p>
              ) : (
                <ul className="care-link-list">
                  {supporters.map((sp) => (
                    <li key={sp.id}>
                      <div className="care-link-name">{sp.label}</div>
                      <div className="hint">
                        Видит: «{sp.scopeTitle}»
                        {sp.since && ` · с ${sp.since.toLocaleDateString("ru-RU")}`}
                        {sp.paused && " · доступ приостановлен"}
                      </div>
                      {describeAlerts(sp.alerts).length > 0 && (
                        <div className="hint">Получает сообщения, если: {describeAlerts(sp.alerts).join(", ")}</div>
                      )}
                      {sp.supportRequestedAt && (
                        <div className="hint">
                          Пациент просил(а) о поддержке{" "}
                          {sp.supportRequestedAt.toLocaleString("ru-RU", {
                            day: "numeric",
                            month: "long",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint">
                Пациент сам решил показать это. Подключает близких, выбирает, что им видно, и отключает только
                пациент; контакты близких здесь не показываются.
              </p>
            </CollapsiblePanel>
          )}

          <p className="zone-label">Со слов пациента</p>

          <CollapsiblePanel
            id="thoughts"
            title="Дневник мыслей"
            forceOpen={focusPanel === "thoughts"}
            summary={thoughtsSummary}
            count={patient._count.thoughts}
          >
            {patient.thoughts.length === 0 ? (
              <p className="empty">Записей пока нет</p>
            ) : (
              <ul className="thought-list">
                {patient.thoughts.map((t) => {
                  const ems = emotionLabels(parseEmotions(t.emotions));
                  return (
                    <li key={t.id}>
                      <span className="thought-date">
                        {new Date(t.createdAt).toLocaleDateString("ru-RU")}
                      </span>
                      {t.kind === "guided" ? (
                        <div className="thought-guided">
                          {t.situation && (
                            <p>
                              <em>Ситуация:</em> {t.situation}
                            </p>
                          )}
                          {t.content && (
                            <p>
                              <em>Мысль:</em> {t.content}
                            </p>
                          )}
                          {t.reframe && (
                            <p>
                              <em>Другой взгляд:</em> {t.reframe}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="thought-body">{t.content}</p>
                      )}
                      {ems.length > 0 && (
                        <p className="thought-emotions">
                          {ems.join(", ")}
                          {t.intensity != null && ` · ${t.intensity}/10`}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CollapsiblePanel>
        </div>
      </div>
    </div>
  );
}
