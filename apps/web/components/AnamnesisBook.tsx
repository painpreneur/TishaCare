"use client";

import { useState } from "react";
import { anamnesisHeadingLabel, splitAnamnesis } from "@/lib/anamnesis";

/**
 * The card's anamnesis as a notebook: every block starts folded to its heading
 * and a one-line preview, opens on its own, and "Раскрыть все / Скрыть все"
 * opens or folds them all. A block without a heading uses its first line as
 * the title. The print record keeps AnamnesisText, always open.
 */
export default function AnamnesisBook({ text }: { text: string }) {
  const blocks = splitAnamnesis(text);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const allOpen = blocks.length > 0 && open.size === blocks.length;

  const toggle = (i: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div className="anamnesis anamnesis-blocks anamnesis-book">
      {blocks.length > 1 && (
        <button
          type="button"
          className="link-btn anamnesis-book-all"
          onClick={() => setOpen(allOpen ? new Set() : new Set(blocks.map((_, i) => i)))}
        >
          {allOpen ? "Скрыть все" : "Раскрыть все"}
        </button>
      )}
      {blocks.map((b, i) => {
        const isOpen = open.has(i);
        const [firstLine, ...restLines] = b.body.split("\n");
        const title = b.heading ? anamnesisHeadingLabel(b.heading) : firstLine;
        // the body under a heading-less block's title is what is left of it
        const body = b.heading ? b.body : restLines.join("\n").trim();
        const preview = b.body.replace(/\s*\n\s*/g, " ");
        return (
          <section key={i} className={`anamnesis-block anamnesis-page${isOpen ? " open" : ""}`}>
            <button type="button" className="anamnesis-page-head" aria-expanded={isOpen} onClick={() => toggle(i)}>
              <svg className="anamnesis-page-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className={b.heading ? "anamnesis-heading" : "anamnesis-page-title"}>{title}</span>
              {!isOpen && b.heading && <span className="anamnesis-page-preview">{preview}</span>}
            </button>
            {isOpen && body && <p className="anamnesis-body">{body}</p>}
          </section>
        );
      })}
    </div>
  );
}
