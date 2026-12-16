"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { anamnesisHeadingLabel, anamnesisHint, editableAnamnesis, type AnamnesisBlock } from "@/lib/anamnesis";

/** A textarea that grows with its text, so a block reads like the card's block. */
export function GrowTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight leaves out the border, and the field is border-box
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} />;
}

/**
 * Anamnesis blocks edited one by one: the heading above, the text in a field
 * that grows. Blocks added here get a heading field. Shared by visit mode and
 * the patient card; empty blocks drop out when the text is joined back.
 */
export function AnamnesisEditor({ blocks, onChange }: { blocks: AnamnesisBlock[]; onChange: (b: AnamnesisBlock[]) => void }) {
  // blocks added here get a heading field (lost on reload, harmless)
  const [added, setAdded] = useState<Set<number>>(() => new Set());

  const update = (i: number, patch: Partial<AnamnesisBlock>) =>
    onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const addBlock = () => {
    setAdded((s) => new Set(s).add(blocks.length));
    onChange([...blocks, { heading: "", body: "" }]);
  };

  return (
    <div className="anamnesis-blocks visit-anamnesis">
      {blocks.map((b, i) => {
        const id = `anam-block-${i}`;
        return (
          <section key={i} className="anamnesis-block">
            {added.has(i) ? (
              <input
                className="anamnesis-heading visit-anamnesis-head"
                value={b.heading ?? ""}
                maxLength={60}
                placeholder="НАЗВАНИЕ БЛОКА"
                aria-label="Название блока"
                onChange={(e) => update(i, { heading: e.target.value.toUpperCase() })}
              />
            ) : (
              b.heading && (
                <label htmlFor={id} className="anamnesis-heading">
                  {anamnesisHeadingLabel(b.heading)}
                </label>
              )
            )}
            <GrowTextarea
              id={id}
              className="anamnesis-body visit-anamnesis-ta"
              value={b.body}
              placeholder={anamnesisHint(b.heading) ?? "Текст"}
              onChange={(e) => update(i, { body: e.target.value })}
            />
          </section>
        );
      })}
      <button type="button" className="link-btn visit-anamnesis-add" onClick={addBlock}>
        + Добавить блок
      </button>
    </div>
  );
}

interface Props {
  /** the patient's anamnesis as it is in the card */
  base: string | null;
  /** the visit's edit, absent until the first change */
  edit: { base: string; blocks: AnamnesisBlock[] } | undefined;
  setEdit: (blocks: AnamnesisBlock[]) => void;
}

/**
 * Visit mode «Анамнез»: the card's blocks, the standard ones the patient lacks
 * offered empty. Empty blocks drop out when the visit is finished.
 */
export default function VisitAnamnesis({ base, edit, setEdit }: Props) {
  return <AnamnesisEditor blocks={edit?.blocks ?? editableAnamnesis(base)} onChange={setEdit} />;
}
