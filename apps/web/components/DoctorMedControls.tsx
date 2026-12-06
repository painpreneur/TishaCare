"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import DrugFields from "@/components/DrugFields";
import TitrationFields, { stepsBody, stepsError, type StepDraft } from "@/components/TitrationFields";
import type { TitrationStep } from "@tishacare/db/client";
import DoseScheduleFields, {
  scheduleBody,
  scheduleError,
  type DoseSchedule,
} from "@/components/DoseScheduleFields";

export interface EditableMed {
  name: string;
  dosage: string;
  reason: string | null;
  form: string;
  frequency: number;
  intervalDays: number | null;
  /** "YYYY-MM-DD" */
  nextDoseOn: string | null;
  depotGraceDays: number | null;
  titrationSteps: TitrationStep[] | null;
}

// Course actions on the patient card: edit or stop an active one (stopping
// asks for a reason; the row stays as history), reactivate or delete a
// stopped one.
export default function DoctorMedControls({
  patientId,
  medId,
  status,
  med,
}: {
  patientId: string;
  medId: string;
  status: string;
  med: EditableMed;
}) {
  const router = useRouter();
  const [stopping, setStopping] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(body: { status: "stopped" | "active"; reason?: string }) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/medications/${medId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Не удалось выполнить");
      return;
    }
    setStopping(false);
    setReason("");
    router.refresh();
  }

  async function remove() {
    if (!window.confirm(`Удалить «${med.name}» навсегда? Вместе с курсом удалятся отметки приёма и отзывы пациента о нём. Отменить это нельзя.`)) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/medications/${medId}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Не удалось удалить");
      return;
    }
    router.refresh();
  }

  if (status !== "active") {
    return (
      <div className="med-controls">
        <button className="link-btn" disabled={busy} onClick={() => patch({ status: "active" })}>
          Возобновить
        </button>
        <button className="link-btn danger" disabled={busy} onClick={remove}>
          Удалить
        </button>
        {error && <span className="error-text">{error}</span>}
      </div>
    );
  }

  if (editing) {
    return <EditCourse patientId={patientId} medId={medId} med={med} onClose={() => setEditing(false)} />;
  }

  if (!stopping) {
    return (
      <div className="med-controls">
        <button className="link-btn" onClick={() => setEditing(true)}>
          Изменить
        </button>
        <button className="link-btn danger" onClick={() => setStopping(true)}>
          Остановить
        </button>
      </div>
    );
  }

  return (
    <div className="med-controls med-stop-form">
      <input
        placeholder="Причина отмены"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <button
        className="btn-primary btn-inline"
        disabled={busy || !reason.trim()}
        onClick={() => patch({ status: "stopped", reason })}
      >
        {busy ? "..." : "Отменить приём"}
      </button>
      <button className="link-btn" onClick={() => setStopping(false)}>
        Отмена
      </button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

function EditCourse({
  patientId,
  medId,
  med,
  onClose,
}: {
  patientId: string;
  medId: string;
  med: EditableMed;
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(med.name);
  const [dosage, setDosage] = useState(med.dosage);
  const [reason, setReason] = useState(med.reason ?? "");
  const [schedule, setSchedule] = useState<DoseSchedule>({
    form: med.form === "depot" ? "depot" : "oral",
    frequency: String(med.frequency),
    intervalDays: med.intervalDays ?? 28,
    nextDoseOn: med.nextDoseOn ?? "",
    graceDays: med.depotGraceDays != null ? String(med.depotGraceDays) : "7",
  });
  const [steps, setSteps] = useState<StepDraft[] | null>(
    med.titrationSteps?.map((s) => ({ ...s, frequency: String(s.frequency) })) ?? null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const titrating = schedule.form === "oral" && steps != null;
    if (!name.trim() || (!titrating && !dosage.trim())) {
      setError("Заполните название и дозировку");
      return;
    }
    const schedErr = titrating ? stepsError(steps) : scheduleError(schedule);
    if (schedErr) {
      setError(schedErr);
      return;
    }
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/medications/${medId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "edit",
        name,
        dosage,
        reason,
        ...scheduleBody(schedule),
        ...(titrating ? stepsBody(steps) : {}),
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Не удалось сохранить");
      return;
    }
    onClose();
    router.refresh();
  }

  return (
    <div className="med-edit-form">
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <DrugFields name={name} dosage={dosage} onName={setName} onDosage={setDosage} />
      </div>
      <DoseScheduleFields drugName={name} value={schedule} onChange={setSchedule} showGrace hideFrequency={steps != null} />
      {schedule.form === "oral" && <TitrationFields drugName={name} value={steps} onChange={setSteps} />}
      <div className="field">
        <label>Показание</label>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn-primary btn-inline" onClick={save} disabled={saving}>
          {saving ? "Сохраняем..." : "Сохранить"}
        </button>
        <button className="link-btn" onClick={onClose}>
          Отмена
        </button>
      </div>
    </div>
  );
}
