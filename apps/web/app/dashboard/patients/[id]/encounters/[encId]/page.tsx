import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { patientAccessWhere } from "@/lib/patientAccess";
import { ENCOUNTER_TYPE_LABEL } from "@/lib/encounter";
import {
  FLAG_ACK_LABEL,
  NOTE_TARGET_LABEL,
  VISIT_FIELD_LABEL,
  fmtDate,
  fmtMood,
  fmtNum,
  minutesSince,
  parseWorkspace,
  readSnapshot,
} from "@/lib/visit";
import { readTopics, topicsLine } from "@/lib/visitTopics";
import { PLAN_KIND_LABEL, PLAN_WHO_LABEL, planDueLabel, type PlanKind, type PlanWho } from "@/lib/visitPlan";

// A finished appointment as a record: the protocol, the in-talk notes with
// where each went, and (for visits run in visit mode) the data frozen at the
// moment it was finished. Read-only: done encounters are append-only.
export default async function EncounterRecordPage({
  params,
  searchParams,
}: {
  params: { id: string; encId: string };
  searchParams: { saved?: string };
}) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;

  const patient = await prisma.patient.findFirst({
    where: { id: params.id, ...patientAccessWhere(doctor) },
    select: { id: true, name: true },
  });
  if (!patient) notFound();

  const enc = await prisma.encounter.findFirst({
    where: { id: params.encId, patientId: patient.id },
    include: {
      doctor: { select: { name: true } },
      planItems: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!enc) notFound();
  if (enc.status === "in_progress") redirect(`/dashboard/patients/${patient.id}/visit/${enc.id}`);
  if (enc.status !== "done") redirect(`/dashboard/patients/${patient.id}?focus=encounters`);

  const snap = readSnapshot(enc.snapshot);
  const ws = enc.workspace ? parseWorkspace(enc.workspace) : null;
  const minutes =
    enc.startedAt && enc.finishedAt ? Math.max(1, Math.round((enc.finishedAt.getTime() - enc.startedAt.getTime()) / 60000)) : null;
  const wants = readTopics(enc.patientTopics);
  const protocol: { label: string; text: string | null }[] = [
    { label: "Пациент хотел обсудить", text: wants ? topicsLine(wants) : null },
    { label: VISIT_FIELD_LABEL.complaints, text: enc.complaints },
    { label: VISIT_FIELD_LABEL.observations, text: enc.observations },
    { label: VISIT_FIELD_LABEL.somatic, text: enc.somatic },
    { label: VISIT_FIELD_LABEL.anamnesisUpdate, text: enc.anamnesisUpdate },
    { label: VISIT_FIELD_LABEL.resources, text: enc.resources },
    { label: "Шкалы", text: enc.scales },
    { label: VISIT_FIELD_LABEL.assessment, text: enc.assessment },
    { label: "Терапия", text: enc.therapy },
    { label: VISIT_FIELD_LABEL.plan, text: enc.plan },
    { label: "Заметка", text: enc.note },
  ];
  const typeLabel = ENCOUNTER_TYPE_LABEL[enc.type as keyof typeof ENCOUNTER_TYPE_LABEL] ?? enc.type;

  return (
    <div className="page visit-record">
      <Link href={`/dashboard/patients/${patient.id}?focus=encounters`} className="back-link">
        ← {patient.name}
      </Link>
      {searchParams.saved && (
        <div className="visit-saved">Приём сохранён. Данные в нём заморожены на момент приёма.</div>
      )}
      <div className="page-header">
        <h2>
          {typeLabel} · {fmtDate(enc.date)}
        </h2>
        <span className="visit-muted">
          {enc.doctor.name}
          {minutes ? ` · ${minutes} мин` : ""}
        </span>
      </div>

      <div className="visit-record-grid">
        <div>
          <div className="panel">
            <h3>Протокол</h3>
            {protocol.filter((p) => p.text).length === 0 && <p className="visit-muted">Протокол не заполнен.</p>}
            {protocol
              .filter((p) => p.text)
              .map((p) => (
                <div key={p.label} className="visit-proto-row">
                  <span className="visit-label">{p.label}</span>
                  <p className="visit-pre">{p.text}</p>
                </div>
              ))}
          </div>
          {enc.planItems.length > 0 && (
            <div className="panel">
              <h3>План до следующего приёма</h3>
              {enc.planItems.map((p) => (
                <p key={p.id} className="visit-line">
                  <span className="visit-plan-kind">{PLAN_KIND_LABEL[p.kind as PlanKind] ?? p.kind}</span> {p.title}
                  <span className="visit-muted">
                    {p.dueOn
                      ? ` · ${planDueLabel({ kind: p.kind as PlanKind, due: p.dueOn.toISOString().slice(0, 10) })}`
                      : p.kind.startsWith("diary") ? " · ежедневно" : ""}
                    {` · ${PLAN_WHO_LABEL[p.who as PlanWho] ?? p.who}`}
                    {p.status !== "open" && ` · ${p.status === "done" ? "выполнено" : "не выполнено"}${p.result ? ` (${p.result})` : ""}`}
                  </span>
                </p>
              ))}
            </div>
          )}
          {ws && ws.notes.length > 0 && enc.startedAt && (
            <div className="panel">
              <h3>Заметки по ходу беседы</h3>
              <ul className="visit-notes">
                {ws.notes.map((n) => (
                  <li key={n.id}>
                    <span className="visit-muted">{minutesSince(enc.startedAt!.toISOString(), n.at)}</span> {n.text}{" "}
                    <span className="visit-target">
                      → {n.to.length ? n.to.map((t) => NOTE_TARGET_LABEL[t]).join(", ") : "не разложено"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {snap && (
          <div>
            <div className="panel">
              <h3>Состояние на тот момент</h3>
              <p className="visit-muted">
                {fmtDate(snap.periodFrom)} → {fmtDate(snap.periodTo)} · {snap.days} дн.
              </p>
              <div className="visit-tiles small">
                <div className="visit-tile">
                  <span className="visit-label">Настроение</span>
                  <strong>{fmtMood(snap.mood.value)}</strong>
                  <span className="visit-muted">{snap.mood.prev === null ? "" : `было ${fmtMood(snap.mood.prev)}`}</span>
                </div>
                <div className="visit-tile">
                  <span className="visit-label">Сон</span>
                  <strong>{snap.sleep.value === null ? "нет данных" : `${fmtNum(snap.sleep.value)} ч`}</strong>
                  <span className="visit-muted">{snap.sleep.prev === null ? "" : `было ${fmtNum(snap.sleep.prev)} ч`}</span>
                </div>
                <div className="visit-tile">
                  <span className="visit-label">Дни с отметками</span>
                  <strong>
                    {snap.checkinDays} из {snap.days}
                  </strong>
                </div>
              </div>
            </div>
            <div className="panel">
              <h3>Диагноз и терапия на тот момент</h3>
              {snap.diagnoses.map((d) => (
                <p key={d.code} className="visit-line">
                  <span className="visit-code">{d.code}</span> {d.name}
                </p>
              ))}
              {snap.meds.length === 0 && <p className="visit-muted">Активных препаратов не было.</p>}
              {snap.meds.map((m) => (
                <p key={m.name + m.dosage} className="visit-line">
                  <strong>{m.name}</strong> {m.dosage}, {m.schedule}
                  {m.titration && <span className="visit-muted"> · {m.titration}</span>}
                  {m.takenPct !== null && <span className="visit-muted"> · принято {m.takenPct}%</span>}
                </p>
              ))}
            </div>
            {(snap.prevPlan ?? []).length > 0 && (
              <div className="panel">
                <h3>Как выполнен прошлый план</h3>
                {snap.prevPlan!.map((p) => {
                  const v = snap.planReview?.[p.id] ?? (p.kind === "next" ? (snap.asked?.includes(p.id) ? "done" : null) : p.ok === null ? null : p.ok ? "done" : "not_done");
                  return (
                    <p key={p.id} className="visit-line">
                      {p.kind === "next" ? `Спросить: ${p.title}` : p.title}
                      {p.result && <span className="visit-muted"> · {p.result}</span>}
                      {" · "}
                      <span className={v === "done" ? "visit-ok" : "visit-muted"}>
                        {v === "done" ? (p.kind === "next" ? "спросили" : "выполнено") : v === "not_done" ? "не выполнено" : "без отметки"}
                      </span>
                    </p>
                  );
                })}
              </div>
            )}
            <div className="panel">
              <h3>Флаги и как отработаны</h3>
              {snap.flags.length === 0 ? (
                <p className="visit-muted">Флагов не было.</p>
              ) : (
                snap.flags.map((f) => (
                  <p key={f.key} className="visit-line">
                    {f.label} · <span className="visit-ok">{snap.flagAcks[f.key] ? FLAG_ACK_LABEL[snap.flagAcks[f.key]] : "без отметки"}</span>
                  </p>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
