"use client";

// Mood as a single friendly face, worst (-2) to best (+2). Hand-drawn SVG so
// there is nothing to license or bundle; the face is isolated here so it can be
// swapped for illustrations later without touching the form. Used both as the
// big face and as the small picker buttons under it. The big face (class
// "mood-face") idles: eyes blink, the tear slides, the sparkle twinkles; the
// small copies stay still (the CSS keys off .mood-face only).

const INK = "#2f3745";

export const MOOD_FILLS: Record<number, string> = {
  [-2]: "#aeb9cc",
  [-1]: "#c3cedd",
  0: "#f3dc8a",
  1: "#f7c94e",
  2: "#f7b733",
};

function Features({ v }: { v: number }) {
  const stroke = { stroke: INK, strokeWidth: 3.5, strokeLinecap: "round" as const, fill: "none" };
  switch (v) {
    case -2:
      return (
        <>
          {/* sad brows (outer ends low), closed downcast eyes, a tear */}
          <path d="M28 36 Q36 32 44 38 M72 36 Q64 32 56 38" {...stroke} />
          <path d="M33 47 Q38 51 43 47 M57 47 Q62 51 67 47" {...stroke} />
          <path d="M36 72 Q50 60 64 72" {...stroke} strokeWidth={4} />
          <path className="mood-tear" d="M68 54 q-4 8 0 11 q4 -3 0 -11z" fill="#6fa8dc" />
        </>
      );
    case -1:
      return (
        <>
          <path d="M29 38 L43 35 M71 38 L57 35" {...stroke} />
          <g className="mood-eyes">
            <circle cx="38" cy="47" r="5" fill={INK} />
            <circle cx="62" cy="47" r="5" fill={INK} />
          </g>
          <path d="M37 70 Q50 63 63 70" {...stroke} strokeWidth={4} />
        </>
      );
    case 0:
      return (
        <>
          <g className="mood-eyes">
            <circle cx="38" cy="46" r="5" fill={INK} />
            <circle cx="62" cy="46" r="5" fill={INK} />
          </g>
          <path d="M38 66 H62" {...stroke} strokeWidth={4} />
        </>
      );
    case 1:
      return (
        <>
          <g className="mood-eyes">
            <circle cx="38" cy="45" r="5" fill={INK} />
            <circle cx="62" cy="45" r="5" fill={INK} />
          </g>
          <ellipse cx="28" cy="58" rx="7" ry="4" fill="#f29c7a" opacity="0.6" />
          <ellipse cx="72" cy="58" rx="7" ry="4" fill="#f29c7a" opacity="0.6" />
          <path d="M35 61 Q50 74 65 61" {...stroke} strokeWidth={4} />
        </>
      );
    default:
      return (
        <>
          {/* smiling closed eyes, blush, open smile, a sparkle */}
          <path d="M31 46 Q38 38 45 46 M55 46 Q62 38 69 46" {...stroke} />
          <ellipse cx="27" cy="58" rx="7" ry="4" fill="#f27a5a" opacity="0.6" />
          <ellipse cx="73" cy="58" rx="7" ry="4" fill="#f27a5a" opacity="0.6" />
          <path d="M33 58 Q50 82 67 58 Z" fill={INK} />
          <path className="mood-sparkle" d="M92 2 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#f27a5a" />
        </>
      );
  }
}

export default function MoodFace({
  value,
  size = 96,
  className = "mood-face",
}: {
  value: number;
  size?: number;
  className?: string;
}) {
  const v = Math.max(-2, Math.min(2, value));
  return (
    <svg
      key={v}
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
      <circle cx="50" cy="50" r="46" style={{ fill: MOOD_FILLS[v], transition: "fill .25s ease" }} />
      <Features v={v} />
    </svg>
  );
}
