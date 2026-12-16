import { anamnesisHeadingLabel, splitAnamnesis } from "@/lib/anamnesis";

export { isAnamnesisHeading, splitAnamnesis, anamnesisHeadingLabel } from "@/lib/anamnesis";

/**
 * Read-only anamnesis in blocks (lib/anamnesis). Plain text without
 * capitalised heading lines renders as before, with line breaks kept.
 */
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
