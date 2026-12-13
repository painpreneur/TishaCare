"use client";

import Image from "next/image";

// The check-in "saved" moment: Тиша hops in with a twig (the same sprite the dam
// uses for "added today"), lands with a little squash, then breathes and sways
// in place. A small check badge pops on his shoulder. Pure CSS animation on the
// existing PNG, so there is nothing to license or load beyond the sprite; all
// motion is dropped under prefers-reduced-motion (see .tisha-done in globals.css).
export default function TishaDone() {
  return (
    <div className="tisha-done" aria-hidden="true">
      <div className="tisha-done-shadow" />
      <div className="tisha-done-hop">
        <div className="tisha-done-idle">
          <Image
            src="/gamification/tisha-today-active.png"
            alt=""
            width={132}
            height={132}
            priority
            className="tisha-done-img"
          />
        </div>
      </div>
      <svg className="tisha-done-badge" width="34" height="34" viewBox="0 0 34 34">
        <circle cx="17" cy="17" r="16" fill="#e5f6ea" stroke="#fff" strokeWidth="2" />
        <path
          d="M10 17.5 L15 22.5 L24 12"
          stroke="#1f9d4b"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    </div>
  );
}
