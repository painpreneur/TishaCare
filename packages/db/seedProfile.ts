// Config for seed.ts: the local dev fixture (demo1234 passwords, @demo.local
// emails, the Mini App dev-bypass Telegram id). Refuses to touch anything but
// a local database.

export interface SeedConfig {
  clinicName: string;
  password: string;
  emails: { admin: string; member: string; inactive: string; solo: string; patient: string };
  /** fixed connect code for the main doctor, or null to generate one */
  adminConnectCode: string | null;
  /** Telegram id for the first patient (Mini App dev bypass) */
  telegramFixtureId: string | null;
}

export function seedConfig(): SeedConfig {
  const url = process.env.DATABASE_URL ?? "";
  const isLocalDb = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
  if (!isLocalDb) {
    throw new Error(
      "seed: the local fixture (demo1234 passwords) only runs against a local database."
    );
  }
  return {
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
