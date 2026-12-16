import { NextRequest, NextResponse } from "next/server";
import { prisma, Prisma, PHQ9_CODE, PHQ9_DEF } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { licenseGate } from "@/lib/license";
import { recordPatientProgress } from "@/lib/patientProgress";
import { loadRunningVisit } from "@/lib/visitAccess";
import { buildVisitOverview } from "@/lib/visitData";
import { applyTherapy, checkTherapy } from "@/lib/visitTherapyApply";
import { allPlanItems, patientPlanLines } from "@/lib/visitPlan";
import { closePrevPlan, savePlanItems, tellPatientAfterVisit } from "@/lib/visitPlanApply";
import { loadScaleBase } from "@/lib/visitScalesData";
import { PHQ_ITEM9, YMRS_ITEMS, phqBand, phqScore, scaleProtocolLines, ymrsFilled, ymrsScore } from "@/lib/visitScales";
import { joinAnamnesis } from "@/lib/anamnesis";
import { parseDiagnoses } from "@/lib/diagnoses";
import { composeFields, visitAnsweredFlags, parseFields, parseWorkspace, VISIT_FIELDS, type VisitSnapshot } from "@/lib/visit";

// "Завершить приём": the running visit becomes the done record.
//   - the protocol fields are composed (typed text + status chips + filed notes),
//   - every triage flag must be acknowledged,
//   - the reviewed data is frozen into `snapshot`,
//   - the anamnesis blocks edited at the visit replace the patient's anamnesis,
//     and any other "what's new" text is appended as its own dated block,
//   - diagnoses set at the visit replace the patient's diagnoses,
//   - the next appointment, if chosen, is scheduled as a planned encounter,
//   - the therapy decisions are applied to the courses (lib/visitTherapyApply),
//   - the plan points are saved and the previous plan closed (lib/visitPlanApply),
//   - "resources and goals" are appended to the patient's card,
//   - a PHQ-9 the doctor filled from the patient's words is stored as the
//     patient's response (marked source "doctor"); the scales go to the protocol,
//   - after the visit is saved the patient gets one message (therapy + plan).
export async function POST(req: NextRequest, { params }: { params: { id: string; encId: string } }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return NextResponse.json({ error: "Не авторизованы" }, { status: 401 });
  const gate = licenseGate(doctor);
  if (gate) return gate;

  const { enc, error } = await loadRunningVisit(doctor, params.id, params.encId);
  if (error) return error;

  const body = await req.json().catch(() => ({}));
  const ws = parseWorkspace(body.workspace);
  ws.plannedDate = parseWorkspace(enc.workspace).plannedDate ?? null;
  const startedAt = enc.startedAt ?? enc.date;
  const fields = composeFields(parseFields(body.fields), ws, startedAt.toISOString());
  // the typed and filed "what's new" without the block edits: what still gets
  // appended to the anamnesis as a dated block
  const anamnesisExtra = composeFields(
    parseFields(body.fields),
    { ...ws, anamnesis: undefined, diagnoses: undefined },
    startedAt.toISOString(),
  ).anamnesisUpdate;
  const diagnoses = ws.diagnoses ? parseDiagnoses(ws.diagnoses.list) : undefined;
  if (typeof diagnoses === "string") return NextResponse.json({ error: `Диагноз: ${diagnoses}` }, { status: 400 });
  const planItems = allPlanItems(ws.notes, ws.plan, startedAt.toISOString(), ws.nextDate);
  const therapy = await checkTherapy(params.id, enc.id, ws.therapy);
  if ("error" in therapy) return NextResponse.json({ error: `Терапия: ${therapy.error}` }, { status: 400 });
  const therapyLines = therapy.plan.text;
  const scaleBase = await loadScaleBase(params.id, startedAt);
  const scaleLines = scaleProtocolLines(ws.scales, scaleBase).join("\n");
  if (VISIT_FIELDS.every((f) => !fields[f].trim()) && !therapyLines && !scaleLines) {
    return NextResponse.json({ error: "Протокол пуст: заполните хотя бы один раздел" }, { status: 400 });
  }

  const finishedAt = new Date();
  const overview = await buildVisitOverview(params.id, enc.startedAt ?? enc.date);
  if (!overview) return NextResponse.json({ error: "Пациент не найден" }, { status: 404 });
  Object.assign(ws.flagAcks, visitAnsweredFlags(overview.flags, ws));
  const missing = overview.flags.filter((f) => !ws.flagAcks[f.key]);
  if (missing.length) {
    return NextResponse.json(
      { error: `Отметьте флаги: ${missing.map((f) => f.label).join("; ")}` },
      { status: 400 },
    );
  }
  const flagAcks = Object.fromEntries(overview.flags.map((f) => [f.key, ws.flagAcks[f.key]]));
  const snapshot: VisitSnapshot = {
    ...overview,
    flagAcks,
    planReview: ws.plan.review,
    asked: ws.plan.asked,
    scaleBase,
    frozenAt: finishedAt.toISOString(),
  };

  let nextDate: Date | null = null;
  if (ws.nextDate) {
    const d = new Date(ws.nextDate); // same as AddEncounter: the date-only string
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    if (Number.isNaN(d.getTime()) || d < startOfToday) {
      return NextResponse.json({ error: "Дата следующего приёма должна быть сегодня или позже" }, { status: 400 });
    }
    nextDate = d;
  }

  // Sequential writes (no interactive transaction through the extended client):
  // side records first, the encounter flip last, so a failure leaves the visit
  // running and "Завершить" can simply be pressed again.
  let therapyTold: string[] = [];
  {
    const tx = prisma;
    const stamp = startedAt.toLocaleDateString("ru-RU");
    {
      const p = await tx.patient.findUnique({ where: { id: params.id }, select: { anamnesis: true, resources: true } });
      // dated entries; a retried finish must not append the same one twice.
      // In the anamnesis the capitalised first line makes the entry its own
      // block («ПРИЁМ 16.12.2026»), the same shape as the rest of the card.
      const append = (cur: string | null | undefined, text: string, block = false) => {
        const entry = block ? `ПРИЁМ ${stamp}\n${text.trim()}` : `${stamp} (приём): ${text.trim()}`;
        if (!text.trim() || cur?.includes(entry)) return cur ?? null;
        return cur?.trim() ? `${cur.trim()}\n\n${entry}` : entry;
      };
      // the blocks are the whole anamnesis as the doctor left it; a retry
      // rebuilds the same text from the same workspace
      const edited = ws.anamnesis ? joinAnamnesis(ws.anamnesis.blocks) || null : (p?.anamnesis ?? null);
      const anamnesis = append(edited, anamnesisExtra, true);
      const resources = append(p?.resources, fields.resources);
      const current = diagnoses
        ? await tx.patientDiagnosis.findMany({ where: { patientId: params.id }, orderBy: { position: "asc" } })
        : [];
      const dxChanged =
        !!diagnoses &&
        JSON.stringify(current.map((d) => [d.code, d.name, d.primary])) !==
          JSON.stringify(diagnoses.map((d) => [d.code, d.name, d.primary]));
      const anamnesisChanged = anamnesis !== (p?.anamnesis ?? null) || dxChanged;
      if (anamnesisChanged || resources !== (p?.resources ?? null)) {
        await tx.patient.update({
          where: { id: params.id },
          data: {
            ...(anamnesis !== (p?.anamnesis ?? null) ? { anamnesis } : {}),
            ...(anamnesisChanged ? { anamnesisUpdatedAt: finishedAt, anamnesisUpdatedById: doctor.id } : {}),
            ...(resources !== (p?.resources ?? null) ? { resources } : {}),
          },
        });
      }
      if (dxChanged && diagnoses) {
        await prisma.$transaction([
          prisma.patientDiagnosis.deleteMany({ where: { patientId: params.id } }),
          prisma.patientDiagnosis.createMany({
            data: diagnoses.map((d, i) => ({
              patientId: params.id,
              code: d.code,
              name: d.name,
              primary: d.primary,
              position: i,
              createdById: doctor.id,
            })),
          }),
        ]);
      }
    }

    if (nextDate) {
      const sameDay = await tx.encounter.findFirst({
        where: {
          patientId: params.id,
          status: "planned",
          date: { gte: new Date(nextDate.getTime() - 12 * 3600e3), lt: new Date(nextDate.getTime() + 12 * 3600e3) },
        },
        select: { id: true },
      });
      if (!sameDay) {
        await tx.encounter.create({
          data: { patientId: params.id, doctorId: doctor.id, type: "visit", status: "planned", date: nextDate },
        });
      }
    }

    therapyTold = await applyTherapy({
      patientId: params.id,
      encounterId: enc.id,
      doctorId: doctor.id,
      th: ws.therapy,
      plan: therapy.plan,
    });

    // PHQ-9 from the patient's words: their response like any other (the
    // triage reads item 9 from it); a retried finish finds it by the visit id.
    const phq = ws.scales.phq;
    if (phq.mode === "done" && phq.source === "doctor") {
      const have = await tx.questionnaireResponse.findFirst({
        where: { patientId: params.id, questionnaire: { code: PHQ9_CODE }, answers: { contains: `"encounterId":"${enc.id}"` } },
        select: { id: true },
      });
      if (!have) {
        const q = await tx.questionnaire.upsert({
          where: { code: PHQ9_CODE },
          update: {},
          create: { code: PHQ9_CODE, title: PHQ9_DEF.title, description: PHQ9_DEF.description },
        });
        const score = phqScore(phq.answers);
        await tx.questionnaireResponse.create({
          data: {
            patientId: params.id,
            questionnaireId: q.id,
            score,
            answers: JSON.stringify({
              submission: phq.answers,
              interpretation: { diagnosis: phqBand(score), selfHarm: (phq.answers[PHQ_ITEM9] ?? 0) > 0 },
              source: "doctor",
              encounterId: enc.id,
            }),
          },
        });
      }
    }

    await savePlanItems(params.id, enc.id, planItems);
    await closePrevPlan({ encounterId: enc.id, prev: overview.prevPlan ?? [], review: ws.plan.review, asked: ws.plan.asked });

    await tx.encounter.update({
      where: { id: enc.id },
      data: {
        status: "done",
        finishedAt,
        complaints: fields.complaints || null,
        observations: fields.observations || null,
        somatic: fields.somatic || null,
        resources: fields.resources || null,
        anamnesisUpdate: fields.anamnesisUpdate || null,
        assessment: fields.assessment || null,
        plan: fields.plan || null,
        therapy: therapyLines || null,
        scales: scaleLines || null,
        ymrsClinician: ymrsFilled(ws.scales.ymrs) === YMRS_ITEMS.length ? ymrsScore(ws.scales.ymrs) : null,
        cgiS: ws.scales.cgi,
        workspace: ws as unknown as Prisma.InputJsonValue,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
  }

  await tellPatientAfterVisit({
    patientId: params.id,
    doctor,
    visitDate: startedAt,
    nextDate,
    therapy: therapyTold,
    plan: patientPlanLines(planItems),
    send: ws.plan.send,
  });
  await recordPatientProgress(params.id);
  return NextResponse.json({ ok: true });
}
