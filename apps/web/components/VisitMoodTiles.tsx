import { fmtDate, fmtMood, fmtNum, type VisitOverview } from "@/lib/visit";

// Mood tiles of the visit overview, live and in the frozen visit card. An
// average alone hides a patient who swings (−2, +2, −2 averages near 0), so
// the doctor sees days by zone and the day-to-day swings, with the average
// demoted to a footnote. Snapshots frozen before moodDays existed fall back
// to the old average tile.

const zoneOf = (v: number) => (v <= -0.5 ? "low" : v >= 0.5 ? "high" : "mid");
const ZONE_WORD = { low: "плохо", mid: "нормально", high: "хорошо" } as const;

function wasText(prev: number | null, fmt: (v: number) => string) {
  return prev === null ? "раньше нет данных" : `было ${fmt(prev)}`;
}

export default function VisitMoodTiles({ overview }: { overview: VisitOverview }) {
  const { mood, moodDays, moodSwing, checkinDays } = overview;
  const total = overview.calendarDays ?? overview.days;

  const daysTile = (
    <div className="visit-tile">
      <span className="visit-label">Дни с отметками</span>
      <strong>
        {checkinDays} из {total}
      </strong>
      <span className="visit-muted">{total ? `${Math.round((checkinDays / total) * 100)}%` : ""}</span>
    </div>
  );

  if (!moodDays) {
    return (
      <>
        <div className="visit-tile">
          <span className="visit-label">Настроение, среднее</span>
          <strong>{fmtMood(mood.value)}</strong>
          <span className="visit-muted">шкала от −2 до +2 · {wasText(mood.prev, fmtMood)}</span>
        </div>
        {daysTile}
      </>
    );
  }

  const recorded = moodDays.low + moodDays.mid + moodDays.high;
  const zones = (["low", "mid", "high"] as const).filter((z) => moodDays[z] > 0);

  return (
    <>
      <div className="visit-tile visit-tile--wide">
        <span className="visit-label">Настроение по дням</span>
        {recorded === 0 ? (
          <strong>нет отметок</strong>
        ) : (
          <strong className="visit-zones">
            {zones.map((z) => (
              <span key={z} className={`visit-zone visit-zone--${z}`}>
                {ZONE_WORD[z]} {moodDays[z]}
              </span>
            ))}
            <span className="visit-muted"> дн.</span>
          </strong>
        )}
        {moodDays.strip && recorded > 0 && (
          <>
            <div
              className="visit-strip"
              role="img"
              aria-label={`По дням: плохо ${moodDays.low}, нормально ${moodDays.mid}, хорошо ${moodDays.high}`}
            >
              {moodDays.strip.map((v, i) => (
                <span
                  key={i}
                  className={`visit-strip__day${v === null ? " is-empty" : ` visit-zone--${zoneOf(v)}`}`}
                  title={v === null ? "нет отметки" : fmtMood(v)}
                />
              ))}
            </div>
            <div className="visit-bars-axis visit-muted">
              <span>{fmtDate(overview.periodFrom)}</span>
              <span>{fmtDate(overview.periodTo)}</span>
            </div>
          </>
        )}
        <span className="visit-muted">
          {mood.value === null
            ? mood.prev === null
              ? "шкала от −2 до +2"
              : `в прошлый период в среднем ${fmtMood(mood.prev)} (шкала от −2 до +2)`
            : `среднее ${fmtMood(mood.value)} по шкале от −2 до +2 · ${wasText(mood.prev, fmtMood)}`}
        </span>
      </div>
      <div className="visit-tile">
        <span className="visit-label">Перепады настроения</span>
        <strong>{moodSwing?.value == null ? "мало отметок" : fmtNum(moodSwing.value)}</strong>
        <span className="visit-muted">
          {moodSwing?.value == null
            ? "нужно хотя бы 3 дня с отметками"
            : `средний скачок между соседними днями · ${wasText(moodSwing.prev, (v) => fmtNum(v))}`}
        </span>
      </div>
      {daysTile}
    </>
  );
}
