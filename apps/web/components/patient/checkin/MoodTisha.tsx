"use client";

import { useEffect } from "react";
import { MOOD_FILLS } from "./MoodFace";

// Тиша as the big mood picture on the check-in mood step, one pose per value
// -2..+2. Each mood has three frames drawn to the same canvas (see
// public/checkin/tisha/): a = pose, b = the same pose with eyes closed (blink),
// c = one small move (head tilt, wave, sigh, hop). The frames are stacked and
// swapped instantly by CSS (.mood-tisha in globals.css) on one shared cycle, so
// a blink never lands on frame c. The small picker faces stay MoodFace: at
// 36px a drawn beaver is unreadable.
//
// The poses alone differ mostly by face (-1 and 0 nearly match), so the mood
// is carried by two more channels: a disc in the scale colour behind him and a
// word under him. Words match the «Динамика» chart tooltip.

export const MOOD_WORD: Record<number, string> = {
  [-2]: "Очень плохо",
  [-1]: "Плохо",
  0: "Нормально",
  1: "Хорошо",
  2: "Отлично",
};

const KEY: Record<number, string> = {
  [-2]: "m2",
  [-1]: "m1",
  0: "0",
  1: "p1",
  2: "p2",
};
const src = (v: number, frame: "a" | "b" | "c") =>
  `/checkin/tisha/mood-${KEY[v]}-${frame}.webp`;

let preloaded = false;

export default function MoodTisha({ value }: { value: number | null }) {
  const v = Math.max(-2, Math.min(2, Math.round(value ?? 0)));

  // Warm the cache once so switching moods never flashes an empty frame.
  useEffect(() => {
    if (preloaded) return;
    preloaded = true;
    for (const m of [-2, -1, 0, 1, 2]) {
      for (const f of ["a", "b", "c"] as const) {
        const img = new Image();
        img.src = src(m, f);
      }
    }
  }, []);

  return (
    <div className="mood-tisha-wrap">
      <div className="mood-tisha-stage">
        <div
          className="mood-tisha-disc"
          style={{ background: value === null ? "#eef1f5" : MOOD_FILLS[v] }}
          aria-hidden="true"
        />
        <div key={v} className="mood-tisha" aria-hidden="true">
          <div className="mood-tisha-body">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="mood-tisha-frame mood-tisha-a"
              src={src(v, "a")}
              alt=""
              width={420}
              height={455}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="mood-tisha-frame mood-tisha-b"
              src={src(v, "b")}
              alt=""
              width={420}
              height={455}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="mood-tisha-frame mood-tisha-c"
              src={src(v, "c")}
              alt=""
              width={420}
              height={455}
            />
          </div>
        </div>
      </div>
      <p
        className={`mood-tisha-word ${value === null ? "is-empty" : ""}`}
        aria-live="polite"
      >
        {value === null ? "Выберите на шкале ниже" : MOOD_WORD[v]}
      </p>
    </div>
  );
}
