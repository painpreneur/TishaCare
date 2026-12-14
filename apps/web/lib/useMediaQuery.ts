"use client";

import { useEffect, useState } from "react";

// True while the CSS media query matches. False on the server and on the
// first client render (so both agree), then follows the window.
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);

  return matches;
}

/** The patient app's wide layout (left menu), same breakpoint as globals.css. */
export const PATIENT_WIDE = "(min-width: 1024px)";
