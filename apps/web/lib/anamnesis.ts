// Anamnesis as blocks. The stored text stays free-form; blank lines split it
// into blocks, and a block whose first line is written in capitals
// ("АЛЛЕРГИИ", "АНАМНЕЗ ЖИЗНИ") gets that line as its heading. The card shows
// the blocks (components/AnamnesisText), visit mode edits them one by one.
// Client-safe: no server imports.

export interface AnamnesisBlock {
  heading: string | null;
  body: string;
}

export function isAnamnesisHeading(line: string): boolean {
  // A trailing "(пояснение)" may be lower-case: «ТЕРАПИЯ (курсы в разделе ...)».
  const t = line.trim().replace(/:$/, "").replace(/\s*\([^)]*\)\s*$/, "");
  if (t.length < 3 || t.length > 60) return false;
  const letters = t.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  return letters.length >= 3 && letters === letters.toUpperCase();
}

export function splitAnamnesis(text: string): AnamnesisBlock[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const [first, ...rest] = block.split("\n");
      if (isAnamnesisHeading(first)) {
        return { heading: first.trim().replace(/:$/, ""), body: rest.join("\n").trim() };
      }
      return { heading: null, body: block };
    });
}

/**
 * Blocks back to the stored text; empty blocks drop out. Blank lines inside a
 * body would split it on the next read, so they collapse to single breaks.
 */
export function joinAnamnesis(blocks: AnamnesisBlock[]): string {
  return blocks
    .map((b) => ({ heading: b.heading?.trim() || null, body: b.body.replace(/\r\n/g, "\n").replace(/\n\s*\n+/g, "\n").trim() }))
    .filter((b) => b.body)
    // a heading the doctor typed in lower case would not read back as one
    .map((b) => (b.heading ? `${isAnamnesisHeading(b.heading) ? b.heading : b.heading.toUpperCase()}\n${b.body}` : b.body))
    .join("\n\n");
}

// Inside the «Анамнез» panel the word is already said: «АНАМНЕЗ ЖИЗНИ» reads
// as «ЖИЗНЬ», «АНАМНЕЗ ЗАБОЛЕВАНИЯ» as «ЗАБОЛЕВАНИЕ».
const NOMINATIVE: Record<string, string> = {
  ЖИЗНИ: "ЖИЗНЬ",
  ЗАБОЛЕВАНИЯ: "ЗАБОЛЕВАНИЕ",
  БОЛЕЗНИ: "БОЛЕЗНЬ",
};

export function anamnesisHeadingLabel(heading: string): string {
  const m = heading.match(/^АНАМНЕЗ\s+(\S+)(.*)$/iu);
  if (!m) return heading;
  const word = NOMINATIVE[m[1].toUpperCase()] ?? m[1];
  return word + m[2];
}

/** Heading key for matching blocks: the label without "(пояснение)", in capitals. */
function headingKey(heading: string | null): string | null {
  if (!heading) return null;
  return anamnesisHeadingLabel(heading.trim())
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/:$/, "")
    .toUpperCase()
    .replace(/Ё/g, "Е");
}

/** The blocks every anamnesis has room for, in their usual order. */
export const STANDARD_BLOCKS: { heading: string; hint: string }[] = [
  { heading: "АЛЛЕРГИИ И НЕПЕРЕНОСИМОСТЬ", hint: "Препараты и реакции на них" },
  { heading: "АНАМНЕЗ ЖИЗНИ", hint: "Работа, семья, соматика" },
  { heading: "АНАМНЕЗ ЗАБОЛЕВАНИЯ", hint: "Начало, эпизоды, госпитализации" },
  { heading: "ТЕРАПИЯ", hint: "Что принимал, что отменено и почему" },
  { heading: "РАННИЕ ПРИЗНАКИ ОБОСТРЕНИЯ", hint: "Что замечает пациент или близкие" },
];

export function anamnesisHint(heading: string | null): string | undefined {
  const k = headingKey(heading);
  return STANDARD_BLOCKS.find((s) => headingKey(s.heading) === k)?.hint;
}

/**
 * The patient's blocks with the standard ones they lack slotted in, empty, at
 * their usual place: before the first existing standard block that comes later.
 */
export function editableAnamnesis(text: string | null): AnamnesisBlock[] {
  const existing = splitAnamnesis(text ?? "");
  const have = new Set(existing.map((b) => headingKey(b.heading)).filter(Boolean));
  const missing = STANDARD_BLOCKS.map((s, i) => ({ ...s, i })).filter((s) => !have.has(headingKey(s.heading)));
  const out: AnamnesisBlock[] = [];
  for (const b of existing) {
    const idx = STANDARD_BLOCKS.findIndex((s) => headingKey(s.heading) === headingKey(b.heading));
    if (idx >= 0) {
      while (missing.length && missing[0].i < idx) out.push({ heading: missing.shift()!.heading, body: "" });
    }
    out.push(b);
  }
  for (const s of missing) out.push({ heading: s.heading, body: "" });
  return out;
}

/**
 * What changed in the anamnesis at the visit, one line per block, for the
 * protocol: an appended tail on its own, a rewritten block in full.
 */
export function anamnesisChangeLines(baseText: string, blocks: AnamnesisBlock[]): string[] {
  const base = splitAnamnesis(baseText);
  const next = splitAnamnesis(joinAnamnesis(blocks));
  const label = (h: string | null) => (h ? anamnesisHeadingLabel(h) : "");
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const lines: string[] = [];
  const usedBase = new Set<number>();
  for (const b of next) {
    const k = headingKey(b.heading);
    const i = base.findIndex((o, j) => !usedBase.has(j) && (k ? headingKey(o.heading) === k : o.body === b.body));
    if (i >= 0) usedBase.add(i);
    const old = i >= 0 ? base[i].body : "";
    if (old === b.body) continue;
    const added = old && b.body.startsWith(old) ? b.body.slice(old.length).trim() : b.body;
    const text = added.replace(/\n+/g, "; ");
    lines.push(b.heading ? `${cap(label(b.heading))}: ${text}` : text);
  }
  base.forEach((o, j) => {
    if (!usedBase.has(j)) lines.push(o.heading ? `${cap(label(o.heading))}: блок удалён` : `Удалено: ${o.body.slice(0, 80)}`);
  });
  return lines;
}
