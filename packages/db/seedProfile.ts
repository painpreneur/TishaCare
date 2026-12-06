// Two ways to run seed.ts:
//   local (default)   the full dev fixture: demo1234 passwords, @demo.local
//                     emails, the Mini App dev-bypass Telegram id. Refuses to
//                     touch anything but a local database.
//   prod-demo         a self-contained "Демо-клиника" inside a real contour
//                     (run by vercel-build on production deploys): password
//                     from DEMO_PASSWORD, example.com emails, no Telegram id,
//                     questionnaires upserted by code. Every run wipes the
//                     previous demo clinic first, so dates stay fresh and
//                     nothing else in the database is touched.

import { Prisma, type PrismaClient } from "@prisma/client";

export type SeedProfile = "local" | "prod-demo";

export interface SeedConfig {
  profile: SeedProfile;
  clinicName: string;
  password: string;
  emails: { admin: string; member: string; inactive: string; solo: string; patient: string };
  /** fixed connect code for the main doctor, or null to generate one */
  adminConnectCode: string | null;
  /** Telegram id for the first patient (Mini App dev bypass), local only */
  telegramFixtureId: string | null;
}

export const DEMO_CLINIC_NAME = "Демо-клиника TishaCare";

export function seedConfig(): SeedConfig {
  const profile: SeedProfile = process.env.SEED_PROFILE === "prod-demo" ? "prod-demo" : "local";
  const url = process.env.DATABASE_URL ?? "";
  const isLocalDb = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

  if (profile === "local") {
    if (!isLocalDb) {
      throw new Error(
        "seed: the local fixture (demo1234 passwords) only runs against a local database. " +
          "For a real contour use SEED_PROFILE=prod-demo with DEMO_PASSWORD."
      );
    }
    return {
      profile,
      clinicName: "Клиника «Ремиссия»",
      password: "demo1234",
      emails: {
        admin: "doctor@demo.local",
        member: "member@demo.local",
        inactive: "inactive@demo.local",
        solo: "solo@demo.local",
        patient: "patient@demo.local",
      },
      adminConnectCode: "DEMO01",
      telegramFixtureId: "1000000001",
    };
  }

  const password = process.env.DEMO_PASSWORD ?? "";
  if (password.length < 12) {
    throw new Error("seed prod-demo: set DEMO_PASSWORD (12+ characters).");
  }
  return {
    profile,
    clinicName: DEMO_CLINIC_NAME,
    password,
    emails: {
      admin: "demo-doctor@example.com",
      member: "demo-member@example.com",
      inactive: "demo-inactive@example.com",
      solo: "demo-solo@example.com",
      patient: "demo-patient@example.com",
    },
    adminConnectCode: null,
    telegramFixtureId: null,
  };
}

/**
 * Removes the previous prod demo: the demo clinic, its doctors (and the solo
 * demo doctor), their patients and everything that hangs off them. Only rows
 * reachable from those ids are deleted.
 */
export async function wipeProdDemo(prisma: PrismaClient, cfg: SeedConfig) {
  const doctors = await prisma.doctor.findMany({
    where: { OR: [{ email: { in: Object.values(cfg.emails) } }, { clinic: { name: cfg.clinicName } }] },
    select: { id: true },
  });
  const clinics = await prisma.clinic.findMany({ where: { name: cfg.clinicName }, select: { id: true } });
  const doctorIds = doctors.map((d) => d.id);
  const clinicIds = clinics.map((c) => c.id);
  const patients = await prisma.patient.findMany({
    where: {
      OR: [
        { clinicId: { in: clinicIds } },
        { email: cfg.emails.patient },
      ],
      // Only patients the seed made: they all belong to the demo clinic. A real
      // patient who typed a demo doctor's code keeps their data (just the link goes).
    },
    select: { id: true },
  });
  const patientIds = patients.map((p) => p.id);
  if (!doctorIds.length && !clinicIds.length && !patientIds.length) return 0;

  // Every model with a patientId / doctorId column, deleted child-first by
  // retrying until the foreign keys let go (cascades do most of it).
  const models = Prisma.dmmf.datamodel.models;
  const scoped = models
    .filter((m) => !["Patient", "Doctor", "Clinic"].includes(m.name))
    .map((m) => ({
      delegate: (prisma as unknown as Record<string, { deleteMany: (a: unknown) => Promise<unknown> }>)[
        m.name.charAt(0).toLowerCase() + m.name.slice(1)
      ],
      where: [
        m.fields.some((f) => f.name === "patientId") && patientIds.length ? { patientId: { in: patientIds } } : null,
        m.fields.some((f) => f.name === "doctorId") && doctorIds.length ? { doctorId: { in: doctorIds } } : null,
        m.fields.some((f) => f.name === "clinicId") && clinicIds.length ? { clinicId: { in: clinicIds } } : null,
      ].filter(Boolean),
    }))
    .filter((m) => m.where.length > 0);

  let pending = scoped;
  for (let pass = 0; pass < 5 && pending.length; pass++) {
    const failed: typeof pending = [];
    for (const m of pending) {
      try {
        await m.delegate.deleteMany({ where: { OR: m.where } });
      } catch {
        failed.push(m);
      }
    }
    pending = failed;
  }
  if (pending.length) throw new Error("seed prod-demo: could not clear the previous demo data");

  await prisma.patient.deleteMany({ where: { id: { in: patientIds } } });
  await prisma.doctor.deleteMany({ where: { id: { in: doctorIds } } });
  await prisma.clinic.deleteMany({ where: { id: { in: clinicIds } } });
  return patientIds.length;
}
