import { createHash, randomBytes } from "crypto";
import { prisma } from "@tishacare/db";

// «Близкие»: a patient lets a relative or friend follow along. The patient
// creates an invite and shares a one-time bot link; the first Telegram account
// that accepts it is bound and the token is cleared. Stage 1 has one scope,
// "signal": the supporter sees only whether the patient has been checking in,
// never mood, notes or any other content. See SupportLink in schema.prisma.

export const SUPPORT_INVITE_TTL_HOURS = 72;
export const MAX_SUPPORT_LINKS = 10;
/** Bot /start payload prefix; the payload is limited to 64 chars [A-Za-z0-9_-]. */
export const SUPPORT_START_PREFIX = "s_";
const SIGNAL_DAYS = 7;

export class SupportLinkError extends Error {
  constructor(message: string, public httpStatus = 400) {
    super(message);
  }
}

export function hashSupportToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken() {
  // 24 bytes -> 32 base64url chars; with the prefix well under the 64-char cap.
  const token = randomBytes(24).toString("base64url");
  return {
    token,
    hash: hashSupportToken(token),
    expiresAt: new Date(Date.now() + SUPPORT_INVITE_TTL_HOURS * 60 * 60 * 1000),
  };
}

let cachedBotUsername: string | null = null;

/** The bot's @username for t.me links: env override, else asked from Telegram once. */
export async function getBotUsername(): Promise<string> {
  if (process.env.TELEGRAM_BOT_USERNAME) return process.env.TELEGRAM_BOT_USERNAME;
  if (cachedBotUsername) return cachedBotUsername;
  if (process.env.TELEGRAM_BOT_TOKEN) {
    try {
      const { bot } = await import("./bot");
      const me = await bot.telegram.getMe();
      cachedBotUsername = me.username;
      return me.username;
    } catch (e) {
      console.error("getMe failed, falling back to the production bot name:", e);
    }
  }
  return "tishacarebot";
}

export async function supportInviteUrl(token: string): Promise<string> {
  return `https://t.me/${await getBotUsername()}?start=${SUPPORT_START_PREFIX}${token}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

// ---------------------------------------------------------------- patient side

export async function listSupportLinks(patientId: string) {
  const links = await prisma.supportLink.findMany({
    where: { patientId, status: { not: "revoked" } },
    orderBy: { createdAt: "desc" },
  });
  const now = Date.now();
  return links.map((l) => ({
    id: l.id,
    label: l.label,
    status: l.status,
    scope: l.scope,
    supporterName: l.supporterName,
    supporterUsername: l.supporterUsername,
    inviteExpired: l.status === "invited" && (!l.inviteExpiresAt || l.inviteExpiresAt.getTime() < now),
    inviteExpiresAt: l.inviteExpiresAt,
    acceptedAt: l.acceptedAt,
    lastSeenAt: l.lastSeenAt,
  }));
}

export async function createSupportInvite(patientId: string, rawLabel: string, consent: boolean) {
  const label = rawLabel.trim().slice(0, 40);
  if (!label) throw new SupportLinkError("Напишите, кого вы приглашаете");
  if (!consent) throw new SupportLinkError("Подтвердите, что понимаете, что увидит близкий");

  const count = await prisma.supportLink.count({ where: { patientId, status: { not: "revoked" } } });
  if (count >= MAX_SUPPORT_LINKS) {
    throw new SupportLinkError(`Можно пригласить не больше ${MAX_SUPPORT_LINKS} человек`);
  }

  const t = newToken();
  const link = await prisma.supportLink.create({
    data: {
      patientId,
      label,
      inviteTokenHash: t.hash,
      inviteExpiresAt: t.expiresAt,
      consentAt: new Date(),
    },
  });
  return { id: link.id, url: await supportInviteUrl(t.token), expiresAt: t.expiresAt };
}

export type SupportPatientAction = "pause" | "resume" | "revoke" | "reissue";

export async function actOnSupportLink(patientId: string, id: string, action: SupportPatientAction) {
  const link = await prisma.supportLink.findFirst({ where: { id, patientId } });
  if (!link || link.status === "revoked") throw new SupportLinkError("Приглашение не найдено", 404);

  switch (action) {
    case "pause":
      if (link.status !== "active") throw new SupportLinkError("Доступ уже не активен");
      await prisma.supportLink.update({ where: { id }, data: { status: "paused" } });
      return {};
    case "resume":
      if (link.status !== "paused") throw new SupportLinkError("Доступ не приостановлен");
      await prisma.supportLink.update({ where: { id }, data: { status: "active" } });
      return {};
    case "revoke":
      await revokeSupportLink(id);
      return {};
    case "reissue": {
      if (link.status !== "invited") throw new SupportLinkError("Приглашение уже принято");
      const t = newToken();
      await prisma.supportLink.update({
        where: { id },
        data: { inviteTokenHash: t.hash, inviteExpiresAt: t.expiresAt },
      });
      return { url: await supportInviteUrl(t.token), expiresAt: t.expiresAt };
    }
  }
}

export async function revokeSupportLink(id: string) {
  await prisma.supportLink.update({
    where: { id },
    data: { status: "revoked", revokedAt: new Date(), inviteTokenHash: null },
  });
}

// -------------------------------------------------------------- supporter side

async function findValidInvite(token: string) {
  if (!token) return null;
  const link = await prisma.supportLink.findUnique({
    where: { inviteTokenHash: hashSupportToken(token) },
    include: { patient: { select: { name: true, telegramId: true } } },
  });
  if (!link || link.status !== "invited") return null;
  if (!link.inviteExpiresAt || link.inviteExpiresAt.getTime() < Date.now()) return null;
  return link;
}

/** What the accept screen shows before the supporter taps «Принять». */
export async function previewSupportInvite(token: string) {
  const link = await findValidInvite(token);
  if (!link) return null;
  return { patientName: firstName(link.patient.name), scope: link.scope };
}

export interface SupporterIdentity {
  id: string;
  name: string | null;
  username: string | null;
}

export async function acceptSupportInvite(token: string, who: SupporterIdentity) {
  const link = await findValidInvite(token);
  if (!link) {
    throw new SupportLinkError("Ссылка уже использована или устарела. Попросите прислать новую.", 410);
  }
  if (link.patient.telegramId === who.id) {
    throw new SupportLinkError("Это ваше собственное приглашение. Отправьте ссылку близкому человеку.");
  }
  const already = await prisma.supportLink.findFirst({
    where: {
      patientId: link.patientId,
      supporterTelegramId: who.id,
      status: { in: ["active", "paused"] },
    },
  });
  if (already) {
    throw new SupportLinkError("Вы уже в числе близких этого человека", 409);
  }

  // Conditional update: two taps racing on the same token, only one binds.
  const { count } = await prisma.supportLink.updateMany({
    where: { id: link.id, status: "invited", inviteTokenHash: link.inviteTokenHash },
    data: {
      status: "active",
      supporterTelegramId: who.id,
      supporterName: who.name,
      supporterUsername: who.username,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      acceptedAt: new Date(),
    },
  });
  if (count === 0) {
    throw new SupportLinkError("Ссылка уже использована или устарела. Попросите прислать новую.", 410);
  }

  await notifyPatientOfAccept(link.id, link.patientId, link.label, who);
  return { id: link.id, patientName: firstName(link.patient.name) };
}

/** Tells the patient who actually opened the link, with a one-tap «Отключить». */
async function notifyPatientOfAccept(linkId: string, patientId: string, label: string, who: SupporterIdentity) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { telegramId: true } });
    if (!patient?.telegramId) return;
    const { bot } = await import("./bot");
    const { Markup } = await import("telegraf");
    const whoLine = [who.name, who.username ? `@${who.username}` : null].filter(Boolean).join(", ");
    await bot.telegram.sendMessage(
      patient.telegramId,
      `${label} (${whoLine || "без имени в Telegram"}) принял(а) приглашение в TishaCare.\n\n` +
        "Теперь этот человек видит только, делали ли вы отметки. Настроение и записи не видны.\n\n" +
        "Если это не тот человек, отключите доступ:",
      Markup.inlineKeyboard([Markup.button.callback("Отключить доступ", `sl:off:${linkId}`)])
    );
  } catch (e) {
    console.error("support accept notification failed:", e);
  }
}

function dayKey(d: Date, timeZone: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export interface SupportedPerson {
  id: string;
  patientName: string;
  status: "active" | "paused";
  /** Null when paused: no data at all is shown then. */
  signal: {
    checkedInToday: boolean;
    lastCheckInAt: string | null;
    /** Oldest first, today last: did the patient check in on that day. */
    days: { date: string; checkedIn: boolean }[];
  } | null;
}

/** Everyone this Telegram user supports, with the "signal" view. Marks them seen. */
export async function listSupportedPeople(telegramId: string): Promise<SupportedPerson[]> {
  const links = await prisma.supportLink.findMany({
    where: { supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
    orderBy: { acceptedAt: "asc" },
    include: { patient: { select: { name: true, timezone: true } } },
  });
  if (links.length === 0) return [];

  await prisma.supportLink.updateMany({
    where: { id: { in: links.map((l) => l.id) } },
    data: { lastSeenAt: new Date() },
  });

  const now = new Date();
  const since = new Date(now.getTime() - (SIGNAL_DAYS + 1) * 24 * 60 * 60 * 1000);

  return Promise.all(
    links.map(async (l): Promise<SupportedPerson> => {
      const base = { id: l.id, patientName: firstName(l.patient.name) };
      if (l.status === "paused") return { ...base, status: "paused", signal: null };

      const tz = l.patient.timezone;
      const [recent, last] = await Promise.all([
        prisma.checkIn.findMany({
          where: { patientId: l.patientId, date: { gte: since } },
          select: { date: true },
        }),
        prisma.checkIn.findFirst({
          where: { patientId: l.patientId },
          orderBy: { date: "desc" },
          select: { date: true },
        }),
      ]);
      const marked = new Set(recent.map((c) => dayKey(c.date, tz)));
      const days = Array.from({ length: SIGNAL_DAYS }, (_, i) => {
        const date = dayKey(new Date(now.getTime() - (SIGNAL_DAYS - 1 - i) * 24 * 60 * 60 * 1000), tz);
        return { date, checkedIn: marked.has(date) };
      });
      return {
        ...base,
        status: "active",
        signal: {
          checkedInToday: days[days.length - 1].checkedIn,
          lastCheckInAt: last?.date.toISOString() ?? null,
          days,
        },
      };
    })
  );
}

/** The supporter stops following someone themselves. */
export async function leaveSupportLink(telegramId: string, id: string) {
  const link = await prisma.supportLink.findFirst({
    where: { id, supporterTelegramId: telegramId, status: { in: ["active", "paused"] } },
  });
  if (!link) throw new SupportLinkError("Не найдено", 404);
  await revokeSupportLink(id);
}
