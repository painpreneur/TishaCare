/**
 * Read-only anamnesis. The text stays free-form; we only give it shape:
 * blank lines split it into blocks, and a block whose first line is written
 * in capitals ("АЛЛЕРГИИ", "АНАМНЕЗ ЖИЗНИ") gets that line as its heading.
 * Plain text without such lines renders as before, with line breaks kept.
 */
export function isAnamnesisHeading(line: string): boolean {
  // A trailing "(пояснение)" may be lower-case: «ТЕРАПИЯ (курсы в разделе ...)».
  const t = line.trim().replace(/:$/, "").replace(/\s*\([^)]*\)\s*$/, "");
  if (t.length < 3 || t.length > 60) return false;
  const letters = t.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  return letters.length >= 3 && letters === letters.toUpperCase();
}

export function splitAnamnesis(text: string): { heading: string | null; body: string }[] {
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

export default function AnamnesisText({ text, className = "anamnesis" }: { text: string; className?: string }) {
  const blocks = splitAnamnesis(text);
  return (
    <div className={`${className} anamnesis-blocks`}>
      {blocks.map((b, i) => (
        <section key={i} className="anamnesis-block">
          {b.heading && <h4 className="anamnesis-heading">{anamnesisHeadingLabel(b.heading)}</h4>}
          {b.body && <p className="anamnesis-body">{b.body}</p>}
        </section>
      ))}
    </div>
  );
}
