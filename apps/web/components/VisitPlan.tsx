"use client";

import { useState } from "react";
import { parseDay } from "@tishacare/db/client";
import { fmtDate, fmtNum, type VisitOverview, type VisitWorkspace } from "@/lib/visit";
import {
  PLAN_KIND_LABEL,
  PLAN_TEMPLATES,
  PLAN_WHO_LABEL,
  allPlanItems,
  fromTemplate,
  patientPlanLines,
  planDueLabel,
  type PlanDraft,
  type PlanTemplate,
  type PlanWho,
} from "@/lib/visitPlan";
import { decisionLine, decisionPatientLine, type TherapyWorkspace } from "@/lib/visitTherapy";
import { therapyMeds } from "@/components/VisitTherapy";
import { PHQ_ITEM9, phqScore } from "@/lib/visitScales";

const ANTIPSYCHOTIC =
  /кветиап|оланзап|рисперид|арипипр|клозап|карипраз|луразид|зипрасид|галоперид|палиперид|сероквел|зипрекс/i;
const LITHIUM = /лити|lithium|седалит|контемнол/i;
const AED = /вальпро|депакин|конвулекс|карбамазеп|финлепсин|окскарбаз/i;

/** Points the visit data argues for, with why; ones already in the plan are left out. */
function suggestions(overview: VisitOverview, ws: VisitWorkspace, today: string): { t: PlanTemplate; why: string }[] {
  const out: { t: PlanTemplate; why: string }[] = [];
  const tpl = (key: string) => PLAN_TEMPLATES.find((t) => t.key === key)!;
  const th: TherapyWorkspace = ws.therapy;
  const changed = therapyMeds(overview)
    .filter((m) => th.decisions[m.id] && th.decisions[m.id].kind !== "keep" && th.decisions[m.id].kind !== "stop")
    .map((m) => m.name);
  const started = th.newMeds.map((n) => n.name);
  const touched = [...changed, ...started];
  const hit = (re: RegExp) => touched.find((n) => re.test(n));

  const ap = hit(ANTIPSYCHOTIC);
  if (ap) out.push({ t: tpl("labs"), why: `${ap}: изменение терапии, контроль метаболических показателей` });
  const li = hit(LITHIUM);
  if (li) out.push({ t: tpl("lithium"), why: `${li}: изменение дозы` });
  const aed = hit(AED);
  if (aed) out.push({ t: tpl("cbc"), why: `${aed}: изменение терапии` });
  const visitPhq = ws.scales.phq.mode === "done" ? ws.scales.phq.answers : null;
  if ((ws.statusChips.suicide ?? []).some((x) => x !== "отрицает")) {
    out.push({ t: tpl("safety"), why: "в статусе отмечены суицидальные мысли" });
  } else if (visitPhq && (visitPhq[PHQ_ITEM9] ?? 0) > 0) {
    out.push({ t: tpl("safety"), why: "PHQ-9 на приёме: пункт 9 выше нуля" });
  }
  const phq = (overview.scales ?? []).find((s) => /PHQ/i.test(s.title));
  if (visitPhq) {
    const n = phqScore(visitPhq);
    if (n >= 10) out.push({ t: tpl("phq"), why: `PHQ-9 на приёме: ${n} баллов, проверить динамику` });
  } else if (phq && phq.score >= 10) out.push({ t: tpl("phq"), why: `последний PHQ-9: ${phq.score} баллов` });
  if (overview.sleep.value !== null && overview.sleep.value < 6.5) {
    out.push({ t: tpl("sleep"), why: `сон в среднем ${fmtNum(overview.sleep.value)} ч` });
  }
  const total = overview.calendarDays ?? overview.days;
  if (total > 0 && overview.checkinDays / total < 0.5) {
    out.push({ t: tpl("mood"), why: `отметки только ${overview.checkinDays} из ${total} дн.` });
  }
  const have = new Set(ws.plan.items.map((i) => i.id));
  return out.filter((s) => !have.has(`t:${s.t.key}`));
}

export default function VisitPlan({
  overview,
  ws,
  setWs,
  today,
  startedAt,
}: {
  overview: VisitOverview;
  ws: VisitWorkspace;
  setWs: (f: (w: VisitWorkspace) => VisitWorkspace) => void;
  today: string;
  startedAt: string;
}) {
  const [custom, setCustom] = useState("");
  const [customWho, setCustomWho] = useState<PlanWho>("patient");
  const todayDate = parseDay(today)!;
  const items = allPlanItems(ws.notes, ws.plan, startedAt, ws.nextDate);
  const meds = therapyMeds(overview);
  const therapyRows = meds
    .filter((m) => ws.therapy.decisions[m.id] && ws.therapy.decisions[m.id].kind !== "keep")
    .map((m) => decisionLine(m, { ...ws.therapy.decisions[m.id], reasons: [], other: "" }, todayDate));
  const therapyPatient = [
    ...meds.map((m) => (ws.therapy.decisions[m.id] ? decisionPatientLine(m, ws.therapy.decisions[m.id], todayDate) : null)),
    ...ws.therapy.newMeds.filter((n) => n.name.trim()).map((n) => `новый препарат: ${n.name} ${n.dosage}, ${n.frequency} р. в день`),
  ].filter((x): x is string => !!x);
  const patientLines = patientPlanLines(items);

  const setPlan = (f: (p: VisitWorkspace["plan"]) => VisitWorkspace["plan"]) => setWs((w) => ({ ...w, plan: f(w.plan) }));
  const addItem = (p: PlanDraft) =>
    setPlan((pl) => (pl.items.some((i) => i.id === p.id) ? pl : { ...pl, items: [...pl.items, p] }));
  const updateItem = (p: PlanDraft, patch: Partial<PlanDraft>) =>
    setPlan((pl) =>
      p.id.startsWith("note:")
        ? { ...pl, titles: { ...pl.titles, [p.id]: patch.title ?? pl.titles[p.id] ?? "" } }
        : { ...pl, items: pl.items.map((i) => (i.id === p.id ? { ...i, ...patch } : i)) },
    );
  const removeItem = (id: string) => setPlan((pl) => ({ ...pl, items: pl.items.filter((i) => i.id !== id) }));
  const sug = suggestions(overview, ws, today);

  return (
    <div className="visit-plan">
      <div className="visit-therapy-head">
        <span className="visit-label">Пункты плана</span>
        <span className="visit-muted">
          {items.length} · пациенту {items.filter((i) => i.who === "patient").length}
        </span>
      </div>

      <ul className="visit-plan-list">
        {therapyRows.map((t) => (
          <li key={t} className="visit-plan-row readonly">
            <span className="visit-plan-kind">Терапия</span>
            <span className="visit-plan-title">{t}</span>
            <span className="visit-muted">из терапии</span>
          </li>
        ))}
        {ws.nextDate && (
          <li className="visit-plan-row readonly">
            <span className="visit-plan-kind">Приём</span>
            <span className="visit-plan-title">Следующий приём, {fmtDate(ws.nextDate)}</span>
            <span className="visit-muted">дата выше</span>
          </li>
        )}
        {items.map((p) => (
          <li key={p.id} className="visit-plan-row">
            <span className="visit-plan-kind">{PLAN_KIND_LABEL[p.kind]}</span>
            <input
              className="visit-plan-input"
              value={p.title}
              maxLength={300}
              aria-label="Пункт плана"
              onChange={(e) => updateItem(p, { title: e.target.value })}
            />
            {!p.id.startsWith("note:") && p.due !== null && p.kind !== "next" ? (
              <input
                type="date"
                className="visit-plan-date"
                min={today}
                value={p.due}
                aria-label="Срок"
                onChange={(e) => updateItem(p, { due: e.target.value || p.due })}
              />
            ) : (
              <span className="visit-muted">{planDueLabel(p)}</span>
            )}
            <span className="visit-muted">
              {PLAN_WHO_LABEL[p.who]} · {p.origin}
            </span>
            {p.id.startsWith("note:") ? (
              <span className="visit-muted" title="Уберите отметку у заметки на сборке протокола">
                из заметки
              </span>
            ) : (
              <button type="button" className="link-btn danger" aria-label="Убрать пункт" onClick={() => removeItem(p.id)}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {!ws.notes.some((n) => n.to.some((t) => t === "rec" || t === "task" || t === "next")) && (
        <p className="visit-muted">
          Заметки, которые на сборке протокола вы отправите в «Рекомендацию пациенту», «Задачу врачу» или «Спросить в следующий
          раз», появятся здесь пунктами.
        </p>
      )}

      {sug.length > 0 && (
        <div className="visit-suggest">
          <span className="visit-label">Предлагаем по данным приёма</span>
          {sug.map((s) => (
            <div key={s.t.key} className="visit-suggest-row">
              <span>
                {s.t.title}
                {s.t.dueDays !== null ? `, до ${fmtDate(`${fromTemplate(s.t, today, "").due}T00:00:00`)}` : ""}{" "}
                <span className="visit-muted">· {s.why}</span>
              </span>
              <button type="button" className="visit-btn" onClick={() => addItem(fromTemplate(s.t, today, "по данным приёма"))}>
                Добавить
              </button>
            </div>
          ))}
        </div>
      )}

      <div>
        <span className="visit-label">Быстро добавить</span>
        <div className="visit-chip-row">
          {PLAN_TEMPLATES.map((t) => {
            const on = ws.plan.items.some((i) => i.id === `t:${t.key}`);
            return (
              <button
                key={t.key}
                type="button"
                className={`visit-chip small${on ? " on" : ""}`}
                aria-pressed={on}
                onClick={() => (on ? removeItem(`t:${t.key}`) : addItem(fromTemplate(t, today, "шаблон")))}
              >
                {on ? "✓ " : "+ "}
                {t.label}
              </button>
            );
          })}
        </div>
        <form
          className="visit-plan-custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (!custom.trim()) return;
            addItem({
              id: `c${Date.now().toString(36)}`,
              kind: customWho === "doctor" ? "task" : "other",
              title: custom.trim(),
              who: customWho,
              due: null,
              origin: "вручную",
            });
            setCustom("");
          }}
        >
          <input
            value={custom}
            maxLength={300}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Свой пункт, например «справка для работы»"
            aria-label="Свой пункт плана"
          />
          {(["patient", "doctor"] as PlanWho[]).map((w) => (
            <button
              key={w}
              type="button"
              className={`visit-chip small${customWho === w ? " on" : ""}`}
              aria-pressed={customWho === w}
              onClick={() => setCustomWho(w)}
            >
              {w === "patient" ? "Пациенту" : "Врачу"}
            </button>
          ))}
          <button type="submit" className="visit-btn">
            Добавить
          </button>
        </form>
      </div>

      <div className="visit-preview">
        <span className="visit-label">Что получит пациент</span>
        {therapyPatient.length === 0 && patientLines.length === 0 ? (
          <p className="visit-muted">Пока нечего отправлять.</p>
        ) : (
          <>
            {therapyPatient.length > 0 && <p className="visit-muted">Лечение</p>}
            {therapyPatient.map((l) => (
              <p key={l}>• {l}</p>
            ))}
            {patientLines.length > 0 && <p className="visit-muted">До следующего приёма</p>}
            {patientLines.map((l) => (
              <p key={l}>• {l}</p>
            ))}
          </>
        )}
        <label className="visit-check">
          <input
            type="checkbox"
            checked={ws.plan.send}
            onChange={(e) => setPlan((pl) => ({ ...pl, send: e.target.checked }))}
          />
          Отправить пациенту план и рекомендации (сообщение в бот, сохранится в приложении)
        </label>
        {!ws.plan.send && therapyPatient.length > 0 && (
          <p className="visit-muted">Об изменениях лечения пациенту всё равно придёт сообщение в бот.</p>
        )}
      </div>
    </div>
  );
}
