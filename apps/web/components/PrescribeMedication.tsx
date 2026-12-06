"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import DrugFields from "@/components/DrugFields";
import DoseScheduleFields, {
  EMPTY_SCHEDULE,
  scheduleBody,
  scheduleError,
  type DoseSchedule,
} from "@/components/DoseScheduleFields";

export default function PrescribeMedication({ patientId }: { patientId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [dosage, setDosage] = useState("");
  const [schedule, setSchedule] = useState<DoseSchedule>(EMPTY_SCHEDULE);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim() || !dosage.trim()) {
      setError("Заполните название и дозировку");
      return;
    }
    const schedErr = scheduleError(schedule);
    if (schedErr) {
      setError(schedErr);
      return;
    }
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/medications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, dosage, reason, ...scheduleBody(schedule) }),
    });
    setSaving(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Не удалось сохранить");
      return;
    }
    setName("");
    setDosage("");
    setSchedule(EMPTY_SCHEDULE);
    setReason("");
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button className="link-btn" onClick={() => setOpen(true)}>
        + Назначить препарат
      </button>
    );
  }

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <DrugFields name={name} dosage={dosage} onName={setName} onDosage={setDosage} />
      </div>
      <DoseScheduleFields drugName={name} value={schedule} onChange={setSchedule} showGrace />
      <div className="field">
        <label>Показание</label>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn-primary btn-inline" onClick={save} disabled={saving}>
          {saving ? "Сохраняем..." : "Назначить"}
        </button>
        <button className="link-btn" onClick={() => setOpen(false)}>
          Отмена
        </button>
      </div>
    </div>
  );
}
