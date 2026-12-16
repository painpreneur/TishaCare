import { isIcdCode, normalizeIcdCode } from "@/lib/icd10";

const MAX_DIAGNOSES = 20;

export interface DiagnosisInput {
  code: string;
  name: string;
  primary: boolean;
}

/** Validated list, or a message for the doctor. Duplicates by code collapse to the first. */
export function parseDiagnoses(raw: unknown): DiagnosisInput[] | string {
  if (!Array.isArray(raw)) return "Неверный формат диагнозов";
  if (raw.length > MAX_DIAGNOSES) return `Не больше ${MAX_DIAGNOSES} диагнозов`;
  const out: DiagnosisInput[] = [];
  for (const item of raw) {
    const code = normalizeIcdCode(String(item?.code ?? ""));
    const name = String(item?.name ?? "").trim().slice(0, 300);
    if (!isIcdCode(code)) return `Код «${item?.code ?? ""}» не похож на код МКБ-10`;
    if (!name) return `Укажите название для ${code}`;
    if (out.some((d) => d.code === code)) continue;
    out.push({ code, name, primary: item?.primary === true });
  }
  // At most one primary: keep the first one flagged.
  let seen = false;
  for (const d of out) {
    if (d.primary && seen) d.primary = false;
    if (d.primary) seen = true;
  }
  return out;
}
