import { prisma } from "@tishacare/db";
import { canDoctorMessagePatient } from "@/lib/doctorNote";
import { notifyPatientTelegram } from "@/lib/patientNotify";
import type { PrevPlanItem } from "@/lib/visit";
import type { PlanDraft, PlanReview } from "@/lib/visitPlan";

// Server side of the plan: points written when the visit is finished, the
// previous plan closed with what this visit found, and one message to the
// patient after the visit is saved.

/** New plan points; a retried finish adds nothing twice (unique per visit + key). */
export async function savePlanItems(patientId: string, encounterId: string, items: PlanDraft[]): Promise<void> {
  if (!items.length) return;
  await prisma.planItem.createMany({
    data: items.map((p) => ({
      patientId,
      encounterId,
      key: p.id.slice(0, 80),
      kind: p.kind,
      title: p.title.slice(0, 300),
      who: p.who,
      ref: p.ref ?? null,
      dueOn: p.due ? new Date(`${p.due}T00:00:00Z`) : null,
      origin: p.origin || null,
    })),
    skipDuplicates: true,
  });
}

/**
 * Closes the previous plan's open points: what the data showed, or what the
 * doctor marked; "ask next time" points count as done when they were gone
 * through. A point nobody judged stays open for the next visit.
 */
export async function closePrevPlan(opts: {
  encounterId: string;
  prev: PrevPlanItem[];
  review: Record<string, PlanReview>;
  asked: string[];
}): Promise<void> {
  const now = new Date();
  for (const p of opts.prev) {
    const verdict: PlanReview | null =
      opts.review[p.id] ??
      (p.kind === "next" ? (opts.asked.includes(p.id) ? "done" : null) : p.ok === null ? null : p.ok ? "done" : "not_done");
    if (!verdict) continue;
    await prisma.planItem.updateMany({
      where: { id: p.id, status: "open" },
      data: { status: verdict, result: p.result, closedAt: now, closedInEncounterId: opts.encounterId },
    });
  }
}

const ddmm = (d: Date) => d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });

/**
 * One message after the visit: therapy changes and the patient's plan points.
 * With "send" on and an active care link it is a doctor note (kept in the Mini
 * App) plus the bot ping; otherwise therapy changes alone go to the bot, as
 * the patient must learn about a new dose either way. Best effort.
 */
export async function tellPatientAfterVisit(opts: {
  patientId: string;
  doctor: { id: string; name: string; clinicId: string | null; role: string };
  visitDate: Date;
  nextDate: Date | null;
  therapy: string[];
  plan: string[];
  send: boolean;
}): Promise<void> {
  const { patientId, doctor, therapy, plan } = opts;
  try {
    if (opts.send && (plan.length || therapy.length) && (await canDoctorMessagePatient(doctor, patientId))) {
      const parts = [`План после приёма ${ddmm(opts.visitDate)}${opts.nextDate ? `, следующий приём ${ddmm(opts.nextDate)}` : ""}`];
      if (therapy.length) parts.push(`Лечение:\n${therapy.map((l) => `• ${l}`).join("\n")}`);
      if (plan.length) parts.push(`До следующего приёма:\n${plan.map((l) => `• ${l}`).join("\n")}`);
      const body = parts.join("\n\n").slice(0, 3000);
      await prisma.doctorNote.create({ data: { patientId, doctorId: doctor.id, body } });
      await notifyPatientTelegram(
        patientId,
        `Сообщение от врача (${doctor.name}):\n\n${body}\n\nОткройте приложение, чтобы отметить прочитанным.`,
      );
      return;
    }
    if (therapy.length) {
      await notifyPatientTelegram(
        patientId,
        `${doctor.name} по итогам приёма изменил(а) терапию:\n` +
          therapy.map((l) => `• ${l}`).join("\n") +
          "\nПодробности в приложении, раздел «Медикаменты».",
      );
    }
  } catch (e) {
    console.error("visit: patient message failed", e);
  }
}
