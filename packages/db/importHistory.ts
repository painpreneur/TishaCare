// One-off import of a patient's past history (anamnesis, ICD-10 diagnoses,
// past and current medication courses) from a JSON file, e.g. transcribed from
// paper discharge summaries. The data file is personal medical data: keep it
// outside the repository (this repo is public).
//
//   npx tsx importHistory.ts --file <path.json> --patient <id> [--apply]
//   npx tsx importHistory.ts --file <path.json> --telegram <telegramId> [--apply]
//   npx tsx importHistory.ts --file <path.json> --name "<exact name>" [--apply]
//
// Without --apply it only prints what it would do. A database that is not on
// localhost also needs --yes-remote. Safe to re-run: diagnoses are matched by
// code, medications by name + start date, and an anamnesis already containing
// the imported text is left alone.

import { readFileSync } from "node:fs";
import { prisma } from "./index";

interface HistoryMed {
  name: string;
  dosage: string;
  frequency?: number;
  form?: "oral" | "depot";
  intervalDays?: number;
  startedAt: string;
  endedAt?: string;
  status: "active" | "stopped" | "switched";
  reason?: string;
  stopReason?: string;
  approxStart?: boolean;
  approxEnd?: boolean;
}

interface HistoryFile {
  anamnesis?: string;
  diagnoses?: { code: string; name: string; primary?: boolean }[];
  medications?: HistoryMed[];
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function day(iso: string): Date {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`Bad date: ${iso}`);
  return d;
}

function dbHost(): string {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
}

function stopNote(m: HistoryMed): string | null {
  const approx = [m.approxStart && "дата начала примерная", m.approxEnd && "дата окончания примерная"].filter(Boolean);
  const parts = [m.stopReason, approx.length ? `(${approx.join(", ")})` : null].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

async function main() {
  const file = arg("file");
  const patientId = arg("patient");
  const telegramId = arg("telegram");
  const name = arg("name");
  const apply = flag("apply");
  if (!file || (!patientId && !telegramId && !name)) {
    throw new Error('Usage: --file <path.json> (--patient <id> | --telegram <telegramId> | --name "<name>") [--apply] [--yes-remote]');
  }

  const host = dbHost();
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (apply && !local && !flag("yes-remote")) {
    throw new Error(`DATABASE_URL points at ${host || "an unknown host"}, not localhost. Add --yes-remote to write there.`);
  }

  const data = JSON.parse(readFileSync(file, "utf8")) as HistoryFile;
  const matches = await prisma.patient.findMany({
    where: patientId ? { id: patientId } : telegramId ? { telegramId } : { name: { equals: name, mode: "insensitive" } },
    include: { diagnoses: true, medications: true },
    take: 5,
  });
  if (matches.length === 0) throw new Error("Patient not found");
  if (matches.length > 1) {
    const list = matches.map((p) => `  ${p.id} ${p.name} tg=${p.telegramId ?? "-"} created ${p.createdAt.toISOString().slice(0, 10)}`);
    throw new Error(`Several patients match, pass --patient <id>:\n${list.join("\n")}`);
  }
  const patient = matches[0];

  console.log(`DB host: ${host}${apply ? "" : "  (dry run, add --apply to write)"}`);
  console.log(`Patient: ${patient.id} ${patient.name}\n`);

  // Anamnesis: set when empty, append when it doesn't already contain the import.
  const text = data.anamnesis?.trim();
  let newAnamnesis: string | null = null;
  if (text) {
    const current = patient.anamnesis?.trim() ?? "";
    if (current.includes(text)) console.log("anamnesis: already imported, skip");
    else {
      newAnamnesis = current ? `${current}\n\n${text}` : text;
      console.log(`anamnesis: ${current ? "append" : "set"} (${text.length} chars)`);
    }
  }

  // Diagnoses: one row per code; never take "primary" from an existing one.
  const existingPrimary = patient.diagnoses.find((d) => d.primary);
  const diagOps: { code: string; name: string; primary: boolean; position: number }[] = [];
  let position = patient.diagnoses.reduce((m, d) => Math.max(m, d.position + 1), 0);
  for (const d of data.diagnoses ?? []) {
    if (patient.diagnoses.some((x) => x.code === d.code)) {
      console.log(`diagnosis ${d.code}: exists, skip`);
      continue;
    }
    const primary = Boolean(d.primary) && !existingPrimary && !diagOps.some((o) => o.primary);
    if (d.primary && !primary) console.log(`diagnosis ${d.code}: primary already set (${existingPrimary?.code}), adding as secondary`);
    diagOps.push({ code: d.code, name: d.name, primary, position: position++ });
    console.log(`diagnosis ${d.code}${primary ? " (primary)" : ""}: add`);
  }

  // Medications: skip a course already there with the same name and start day.
  const medOps: HistoryMed[] = [];
  for (const m of data.medications ?? []) {
    const start = day(m.startedAt).toISOString().slice(0, 10);
    const dup = patient.medications.some(
      (x) => x.name === m.name && x.startedAt.toISOString().slice(0, 10) === start,
    );
    if (m.status !== "active" && !m.endedAt) throw new Error(`${m.name} ${start}: stopped course needs endedAt`);
    console.log(`medication ${m.name} ${m.dosage}, ${start} → ${m.endedAt ?? "now"} [${m.status}]: ${dup ? "exists, skip" : "add"}`);
    if (!dup) medOps.push(m);
  }

  if (!apply) return;

  await prisma.$transaction(async (tx) => {
    if (newAnamnesis !== null) {
      await tx.patient.update({
        where: { id: patient.id },
        data: { anamnesis: newAnamnesis, anamnesisUpdatedAt: new Date() },
      });
    }
    for (const d of diagOps) {
      await tx.patientDiagnosis.create({ data: { patientId: patient.id, ...d } });
    }
    for (const m of medOps) {
      const depot = m.form === "depot";
      await tx.medication.create({
        data: {
          patientId: patient.id,
          name: m.name,
          dosage: m.dosage,
          frequency: depot ? 1 : (m.frequency ?? 1),
          form: depot ? "depot" : "oral",
          intervalDays: depot ? (m.intervalDays ?? null) : null,
          reason: m.reason ?? null,
          status: m.status,
          stopReason: m.status === "active" ? null : stopNote(m),
          prescriberType: "external",
          startedAt: day(m.startedAt),
          endedAt: m.endedAt ? day(m.endedAt) : null,
        },
      });
    }
  });
  console.log(`\nDone: anamnesis ${newAnamnesis !== null ? "updated" : "unchanged"}, ${diagOps.length} diagnoses, ${medOps.length} medications.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
