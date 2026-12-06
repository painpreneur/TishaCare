"use client";

import { useEffect, useState } from "react";
import {
  CGI_LEVELS,
  PHQ_ITEM9,
  PHQ_ITEMS,
  PHQ_OPTS,
  PHQ_SOURCE_LABEL,
  YMRS_ITEMS,
  YMRS_LEVELS,
  emptyScales,
  phqBand,
  phqScore,
  ymrsBand,
  ymrsFilled,
  ymrsScore,
  type ScaleBase,
  type ScaleWorkspace,
} from "@/lib/visitScales";

const ddmm = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
const DAY = 86400000;

export default function VisitScales({
  patientId,
  encounterId,
  base,
  sc,
  setSc,
}: {
  patientId: string;
  encounterId: string;
  base: ScaleBase;
  sc: ScaleWorkspace;
  setSc: (f: (s: ScaleWorkspace) => ScaleWorkspace) => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const [ymrsOpen, setYmrsOpen] = useState(() => ymrsFilled(sc.ymrs) > 0);
  const phq = sc.phq;
  const setPhq = (patch: Partial<ScaleWorkspace["phq"]>) => setSc((s) => ({ ...s, phq: { ...s.phq, ...patch } }));
  const resetPhq = () => setSc((s) => ({ ...s, phq: emptyScales().phq }));

  // While the patient fills it in the bot: their progress, then the result.
  useEffect(() => {
    if (phq.mode !== "sent" || !phq.sentAt) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(
          `/api/patients/${patientId}/visits/${encounterId}/scales?since=${encodeURIComponent(phq.sentAt!)}`,
        );
        if (!res.ok || stop) return;
        const d = (await res.json()) as { done?: { id: string; answers: number[] }; answered?: number };
        if (stop) return;
        if (d.done) {
          setSc((s) =>
            s.phq.mode === "sent"
              ? { ...s, phq: { ...s.phq, mode: "done", answers: d.done!.answers, source: "bot", responseId: d.done!.id } }
              : s,
          );
        } else setAnswered(d.answered ?? 0);
      } catch {
        // try again on the next tick
      }
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [phq.mode, phq.sentAt, patientId, encounterId, setSc]);

  async function sendToBot() {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/visits/${encounterId}/scales`, { method: "POST" });
    const d = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) {
      setError(d.error || "Не удалось отправить");
      return;
    }
    setAnswered(0);
    setPhq({ mode: "sent", sentAt: d.sentAt, answers: Array(9).fill(null), source: null, responseId: null });
  }

  const pickPhq = (i: number, v: number) =>
    setSc((s) => {
      const answers = s.phq.answers.slice();
      answers[i] = answers[i] === v ? null : v;
      const full = answers.every((a) => a !== null);
      return { ...s, phq: { ...s.phq, answers, mode: full ? "done" : "manual", source: full ? "doctor" : null } };
    });

  const score = phqScore(phq.answers);
  const filled = phq.answers.filter((a) => a !== null).length;
  const daysSince = base.phq ? Math.floor((Date.now() - Date.parse(base.phq.date)) / DAY) : null;
  const changes =
    base.phq?.answers && phq.mode === "done"
      ? phq.answers
          .map((v, i) => ({ v: v ?? 0, was: base.phq!.answers![i], i }))
          .filter((c) => c.v !== c.was)
      : [];

  const yFilled = ymrsFilled(sc.ymrs);
  const ySum = ymrsScore(sc.ymrs);
  const pickYmrs = (i: number, v: number) =>
    setSc((s) => {
      const ymrs = s.ymrs.slice();
      ymrs[i] = ymrs[i] === v ? null : v;
      return { ...s, ymrs };
    });

  return (
    <div className="visit-scales">
      <p className="visit-muted">
        Самоотчёт пациент заполняет сам, как дома. Клинические шкалы заполняет врач по ходу беседы. В результате всегда видно,
        кто заполнял.
      </p>

      <div className="visit-scale">
        <div className="visit-scale-head">
          <strong>PHQ-9</strong>
          <span className="visit-tag">самоотчёт</span>
          <span className="visit-muted">
            {base.phq
              ? `Последний раз ${ddmm(base.phq.date)}: ${base.phq.score} баллов, ${base.phq.byDoctor ? "со слов пациента" : "пациент сам"}`
              : "Раньше не проходил"}
          </span>
        </div>

        {phq.mode === "idle" && (
          <>
            {daysSince !== null && daysSince >= 14 && (
              <p className="visit-warn">Прошло {daysSince} дн., а шкала охватывает 2 недели: стоит повторить.</p>
            )}
            {daysSince !== null && daysSince < 14 && (
              <p className="visit-muted">Прошло {daysSince} дн.: шкала охватывает 2 недели, повтор пока не обязателен.</p>
            )}
            <div className="visit-chip-row">
              <button type="button" className="visit-btn visit-btn-primary" disabled={sending} onClick={sendToBot}>
                {sending ? "Отправляю…" : "Отправить пациенту сейчас"}
              </button>
              <button type="button" className="visit-btn" onClick={() => setPhq({ mode: "manual" })}>
                Заполнить со слов пациента
              </button>
            </div>
            {error && <p className="visit-error">{error}</p>}
          </>
        )}

        {phq.mode === "sent" && (
          <>
            <div className="visit-scale-progress">
              <div className="visit-progress-bar">
                <div style={{ width: `${Math.round((answered / 9) * 100)}%` }} />
              </div>
              <span>Заполняет в боте… {answered} из 9</span>
            </div>
            <p className="visit-muted">
              Опросник открыт у пациента в боте. Результат появится здесь сам, можно продолжать беседу.
            </p>
            <div className="visit-chip-row">
              <button type="button" className="visit-btn" onClick={resetPhq}>
                Отменить
              </button>
              <button type="button" className="visit-btn" onClick={() => setPhq({ mode: "manual", sentAt: null })}>
                Заполнить со слов пациента
              </button>
            </div>
          </>
        )}

        {phq.mode === "manual" && (
          <>
            <p className="visit-muted">
              «Как часто за последние 2 недели вас беспокоило…» Результат будет помечен «врач со слов пациента».
            </p>
            {PHQ_ITEMS.map((label, i) => (
              <div key={label} className="visit-chip-row">
                <span className="visit-chip-row-label">
                  {i + 1}. {label}
                </span>
                {PHQ_OPTS.map((o, v) => (
                  <button
                    key={o}
                    type="button"
                    className={`visit-chip small${phq.answers[i] === v ? " on" : ""}`}
                    aria-pressed={phq.answers[i] === v}
                    onClick={() => pickPhq(i, v)}
                  >
                    {v} · {o}
                  </button>
                ))}
              </div>
            ))}
            <div className="visit-chip-row">
              <span className="visit-muted">Отвечено {filled} из 9</span>
              <button type="button" className="visit-btn" onClick={resetPhq}>
                Отменить
              </button>
            </div>
          </>
        )}

        {phq.mode === "done" && phq.source && (
          <>
            <div className="visit-scale-result">
              <span className="visit-scale-score">{score}</span>
              <span>{phqBand(score)}</span>
              {base.phq && (
                <span className={score > base.phq.score ? "visit-worse" : score < base.phq.score ? "visit-better" : "visit-muted"}>
                  {score === base.phq.score ? "как в прошлый раз" : `было ${base.phq.score}`}
                </span>
              )}
              <span className="visit-muted">{PHQ_SOURCE_LABEL[phq.source]}</span>
            </div>
            {(phq.answers[PHQ_ITEM9] ?? 0) > 0 && (
              <p className="visit-error">
                Пункт 9 выше нуля: {phq.source === "bot" ? "флаг в триаже уже появился" : "при завершении приёма появится флаг в триаже"}.
                Стоит пересмотреть план безопасности, он предложен в разделе «План».
              </p>
            )}
            {base.phq?.answers && (
              <div>
                <span className="visit-label">Изменилось по пунктам с {ddmm(base.phq.date)}</span>
                {changes.length === 0 && <p className="visit-muted">Ответы совпадают с прошлым разом</p>}
                {changes.map((c) => (
                  <div key={c.i} className="visit-scale-change">
                    <span>{PHQ_ITEMS[c.i]}</span>
                    <span className={c.v < c.was ? "visit-better" : "visit-worse"}>
                      {c.was} → {c.v}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {phq.source === "doctor" && (
              <div className="visit-chip-row">
                <button type="button" className="visit-btn" onClick={() => setPhq({ mode: "manual", source: null })}>
                  Изменить ответы
                </button>
              </div>
            )}
            <div className="visit-chip-row">
              <button type="button" className="visit-btn" onClick={resetPhq}>
                Провести заново
              </button>
              {phq.source === "bot" && <span className="visit-muted">ответ пациента уже сохранён в его карте</span>}
            </div>
          </>
        )}
      </div>

      <div className="visit-scale">
        <div className="visit-scale-head">
          <strong>YMRS, оценка врача</strong>
          <span className="visit-tag clinical">клиническая</span>
          <span className="visit-muted">
            {[
              base.ymrsSelf && `Самооценка пациента ${ddmm(base.ymrsSelf.date)}: ${base.ymrsSelf.score}`,
              base.ymrsClinician && `оценка врача ${ddmm(base.ymrsClinician.date)}: ${base.ymrsClinician.score}`,
            ]
              .filter(Boolean)
              .join(", ") || "Раньше не оценивалась"}
          </span>
        </div>
        {!ymrsOpen ? (
          <>
            <p className="visit-muted">11 пунктов по клиническому интервью и наблюдению. Заполняйте по ходу беседы, в любом порядке.</p>
            <div>
              <button type="button" className="visit-btn visit-btn-primary" onClick={() => setYmrsOpen(true)}>
                Начать оценку
              </button>
            </div>
          </>
        ) : (
          <>
            {YMRS_ITEMS.map(([label, w], i) => (
              <div key={label} className="visit-chip-row">
                <span className="visit-chip-row-label">
                  {label} {w === 2 && <span className="visit-muted">×2</span>}
                </span>
                {YMRS_LEVELS.map((lv, k) => (
                  <button
                    key={lv}
                    type="button"
                    className={`visit-chip small${sc.ymrs[i] === k ? " on" : ""}`}
                    aria-pressed={sc.ymrs[i] === k}
                    aria-label={`${label}: ${lv}`}
                    title={lv}
                    onClick={() => pickYmrs(i, k)}
                  >
                    {k * w}
                  </button>
                ))}
                <span className="visit-muted">{sc.ymrs[i] === null ? "" : YMRS_LEVELS[sc.ymrs[i]!]}</span>
              </div>
            ))}
            <div className="visit-scale-result">
              <span className="visit-muted">Заполнено {yFilled} из 11</span>
              <span className="visit-scale-score">{ySum}</span>
              {yFilled === 11 ? <span>{ymrsBand(ySum)}</span> : <span className="visit-muted">в протокол попадёт, когда заполнены все пункты</span>}
              {yFilled === 0 && (
                <button type="button" className="visit-btn" onClick={() => setYmrsOpen(false)}>
                  Свернуть
                </button>
              )}
            </div>
            {base.ymrsSelf && yFilled === 11 && (
              <p className="visit-muted">
                Пациент (самооценка {ddmm(base.ymrsSelf.date)}): <strong>{base.ymrsSelf.score}</strong>, врач: <strong>{ySum}</strong>.{" "}
                {Math.abs(ySum - base.ymrsSelf.score) >= 6
                  ? ySum > base.ymrsSelf.score
                    ? "Пациент оценивает себя заметно ниже: возможна сниженная критика."
                    : "Пациент оценивает себя заметно выше, чем видно на приёме."
                  : "Оценки близки."}
              </p>
            )}
          </>
        )}
      </div>

      <div className="visit-scale">
        <div className="visit-scale-head">
          <strong>CGI-S, общая тяжесть состояния</strong>
          <span className="visit-tag clinical">клиническая</span>
          <span className="visit-muted">
            {base.cgi.length ? `Раньше: ${base.cgi.map((c) => `${ddmm(c.date)} · ${c.value}`).join(", ")}` : "Раньше не оценивалась"}
          </span>
        </div>
        <div className="visit-chip-row">
          {CGI_LEVELS.map((l, k) => (
            <button
              key={l}
              type="button"
              className={`visit-chip small${sc.cgi === k + 1 ? " on" : ""}`}
              aria-pressed={sc.cgi === k + 1}
              onClick={() => setSc((s) => ({ ...s, cgi: s.cgi === k + 1 ? null : k + 1 }))}
            >
              {k + 1} {l}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
