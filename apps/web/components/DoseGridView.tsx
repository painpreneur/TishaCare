import type { DoseCell, DoseGrid } from "@/lib/doseGrid";

// The week of doses behind the «пропущено N доз» flag: days across, dose times
// down, one block per drug. Folded by default (a native <details>), so the flag
// stays one line until the doctor wants the detail. No hooks, so it renders on
// the server (patient card) and inside client components (visit mode) alike.

const CELL_LABEL: Record<DoseCell, string> = {
  taken: "принята",
  skipped: "пропущена",
  unanswered: "нет ответа",
  upcoming: "ещё впереди",
};

function dayHead(key: string): { wd: string; dd: string } {
  const d = new Date(`${key}T12:00:00Z`);
  return {
    wd: d.toLocaleDateString("ru-RU", { weekday: "short", timeZone: "UTC" }),
    dd: d.toLocaleDateString("ru-RU", { day: "2-digit", timeZone: "UTC" }),
  };
}

export default function DoseGridView({ grid }: { grid: DoseGrid }) {
  const heads = grid.days.map(dayHead);
  return (
    <details className="dose-grid-fold">
      <summary>
        <span className="dose-grid-fold__icon" aria-hidden>
          ▦
        </span>
        <span className="dose-grid-fold__show">Показать приёмы по дням</span>
        <span className="dose-grid-fold__hide">Скрыть приёмы</span>
      </summary>
      <div className="dose-grid">
        {grid.meds.map((m) => (
          <div key={m.medicationId} className="dose-grid__med">
            {grid.meds.length > 1 && <p className="dose-grid__name">{m.name}</p>}
            <div
              className="dose-grid__table"
              style={{ gridTemplateColumns: `auto repeat(${grid.days.length}, minmax(0, 1fr))` }}
              role="table"
              aria-label={`${m.name}: приёмы за неделю`}
            >
              <span role="columnheader" />
              {heads.map((h, i) => (
                <span key={grid.days[i]} className="dose-grid__day" role="columnheader">
                  {h.wd} {h.dd}
                </span>
              ))}
              {m.rows.map((r) => (
                <div key={r.time} className="dose-grid__row" role="row">
                  <span className="dose-grid__time" role="rowheader">
                    {r.time}
                  </span>
                  {r.cells.map((c, i) => (
                    <span
                      key={grid.days[i]}
                      role="cell"
                      className={`dose-grid__cell${c ? ` is-${c}` : ""}`}
                      title={c ? `${heads[i].dd}, ${r.time}: ${CELL_LABEL[c]}` : undefined}
                      aria-label={c ? CELL_LABEL[c] : "не назначено"}
                    >
                      {c === "taken" ? "✓" : c === "skipped" ? "✕" : ""}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
        <p className="dose-grid__legend">
          <span className="dose-grid__cell is-taken">✓</span> принята
          <span className="dose-grid__cell is-skipped">✕</span> пропущена
          <span className="dose-grid__cell is-unanswered" /> нет ответа
        </p>
      </div>
    </details>
  );
}
