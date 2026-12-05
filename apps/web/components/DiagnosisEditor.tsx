"use client";

import { useMemo, useState } from "react";
import { isIcdCode, lookupIcd, normalizeIcdCode, searchIcd } from "@/lib/icd10";

export interface DiagnosisDraft {
  code: string;
  name: string;
  primary: boolean;
  /** Set when the title came from a parent code (F25.21 -> F25.2): a cue to refine it. */
  fromParent?: string;
}

interface Props {
  value: DiagnosisDraft[];
  onChange: (next: DiagnosisDraft[]) => void;
}

/** Read-only list for the anamnesis panel and the print record. */
export function DiagnosisList({ items }: { items: { code: string; name: string; primary: boolean }[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="dx-list">
      {items.map((d) => (
        <li key={d.code}>
          <span className="dx-code">{d.code}</span>
          <span className="dx-name">
            {d.name}
            {d.primary && <span className="dx-primary">основной</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function DiagnosisEditor({ value, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestions = useMemo(() => searchIcd(query), [query]);
  const typedCode = normalizeIcdCode(query);
  const typedIsCode = isIcdCode(typedCode);
  // A typed code the reference does not list as-is (F25.21): offer it on top.
  const offerTyped = typedIsCode && !suggestions.some((s) => s.code === typedCode);

  function add(code: string, name?: string) {
    setError(null);
    const norm = normalizeIcdCode(code);
    if (value.some((d) => d.code === norm)) {
      setError(`${norm} уже в списке`);
      return;
    }
    let fromParent: string | undefined;
    if (name === undefined) {
      const match = lookupIcd(norm);
      name = match?.name ?? "";
      if (match && !match.exact) fromParent = match.source;
    }
    onChange([...value, { code: norm, name, primary: value.length === 0, fromParent }]);
    setQuery("");
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (typedIsCode) add(typedCode);
    else if (suggestions.length > 0) add(suggestions[0].code, suggestions[0].name);
  }

  function update(i: number, patch: Partial<DiagnosisDraft>) {
    onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  }

  function setPrimary(i: number) {
    onChange(value.map((d, j) => ({ ...d, primary: j === i })));
  }

  function remove(i: number) {
    const next = value.filter((_, j) => j !== i);
    if (value[i].primary && next.length > 0 && !next.some((d) => d.primary)) next[0] = { ...next[0], primary: true };
    onChange(next);
  }

  return (
    <div className="field">
      <label>Диагнозы по МКБ-10</label>

      {value.length > 0 && (
        <ul className="dx-edit-list">
          {value.map((d, i) => (
            <li key={d.code}>
              <div className="dx-edit-row">
                <span className="dx-code">{d.code}</span>
                <textarea
                  rows={2}
                  value={d.name}
                  onChange={(e) => update(i, { name: e.target.value, fromParent: undefined })}
                  placeholder="Название диагноза"
                  aria-label={`Название для ${d.code}`}
                />
                <button type="button" className="link-btn danger" onClick={() => remove(i)} aria-label={`Убрать ${d.code}`}>
                  Убрать
                </button>
              </div>
              <div className="dx-edit-meta">
                <label className="choice">
                  <input type="radio" name="dx-primary" checked={d.primary} onChange={() => setPrimary(i)} />
                  основной
                </label>
                {d.fromParent && (
                  <span className="hint">
                    Название подставлено от {d.fromParent}, уточните при необходимости
                  </span>
                )}
                {!d.name && <span className="hint">Кода нет в справочнике, впишите название</span>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="dx-search">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setError(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={handleKeyDown}
          placeholder="Код или название, например F25.21 или «депрессивный»"
          aria-label="Добавить диагноз"
        />
        {open && query.trim() && (offerTyped || suggestions.length > 0) && (
          <ul className="dx-suggest" role="listbox">
            {offerTyped && (
              <li>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(typedCode)}>
                  <span className="dx-code">{typedCode}</span>
                  <span className="dx-name">
                    {lookupIcd(typedCode)?.name ?? "Нет в справочнике, название впишете сами"}
                  </span>
                </button>
              </li>
            )}
            {suggestions.map((s) => (
              <li key={s.code}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s.code, s.name)}>
                  <span className="dx-code">{s.code}</span>
                  <span className="dx-name">{s.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p className="hint dx-error">{error}</p>}
    </div>
  );
}
