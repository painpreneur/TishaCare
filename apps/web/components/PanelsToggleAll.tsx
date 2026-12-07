"use client";

import { useEffect, useState } from "react";
import { PANELS_QUERY_EVENT, PANELS_SET_EVENT, PANELS_STATE_EVENT } from "./CollapsiblePanel";

// One button for every CollapsiblePanel on the page: "Раскрыть все" while any
// panel is folded, "Скрыть все" once all are open.
export default function PanelsToggleAll() {
  const [states, setStates] = useState<Record<string, boolean>>({});

  useEffect(() => {
    function onState(e: Event) {
      const { id, open } = (e as CustomEvent<{ id: string; open: boolean | null }>).detail;
      setStates((prev) => {
        if (open === null) {
          if (!(id in prev)) return prev;
          const rest = { ...prev };
          delete rest[id];
          return rest;
        }
        return prev[id] === open ? prev : { ...prev, [id]: open };
      });
    }
    window.addEventListener(PANELS_STATE_EVENT, onState);
    window.dispatchEvent(new Event(PANELS_QUERY_EVENT));
    return () => window.removeEventListener(PANELS_STATE_EVENT, onState);
  }, []);

  const values = Object.values(states);
  if (values.length === 0) return null;
  const anyClosed = values.some((v) => !v);

  return (
    <button
      type="button"
      className="link-btn"
      onClick={() =>
        window.dispatchEvent(new CustomEvent(PANELS_SET_EVENT, { detail: { open: anyClosed } }))
      }
    >
      {anyClosed ? "Раскрыть все" : "Скрыть все"}
    </button>
  );
}
