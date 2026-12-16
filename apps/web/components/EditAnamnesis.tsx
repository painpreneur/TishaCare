"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AnamnesisText from "@/components/AnamnesisText";
import DiagnosisEditor, { DiagnosisList, type DiagnosisDraft } from "@/components/DiagnosisEditor";

interface Props {
  patientId: string;
  anamnesis: string | null;
  birthDate: string | null;
  diagnoses: { code: string; name: string; primary: boolean }[];
  /** Clinic licence inactive: show the anamnesis, hide the edit affordance. */
  readOnly?: boolean;
}

export default function EditAnamnesis({ patientId, anamnesis, birthDate, diagnoses, readOnly = false }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(anamnesis ?? "");
  const [date, setDate] = useState(birthDate ?? "");
  const [dx, setDx] = useState<DiagnosisDraft[]>(diagnoses);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEditing() {
    setValue(anamnesis ?? "");
    setDate(birthDate ?? "");
    setDx(diagnoses);
    setError(null);
    setEditing(true);
  }

  async function handleSave() {
    const unnamed = dx.find((d) => !d.name.trim());
    if (unnamed) {
      setError(`Впишите название для ${unnamed.code}`);
      return;
    }
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        anamnesis: value,
        birthDate: date,
        diagnoses: dx.map(({ code, name, primary }) => ({ code, name, primary })),
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error ?? "Не удалось сохранить");
      return;
    }
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    return (
      <div>
        <DiagnosisList items={diagnoses} />
        {anamnesis ? <AnamnesisText text={anamnesis} /> : diagnoses.length === 0 && <p className="anamnesis">Нет данных</p>}
        {birthDate && (
          <p className="empty" style={{ marginTop: 4 }}>
            Дата рождения: {new Date(birthDate).toLocaleDateString("ru-RU")}
          </p>
        )}
        {!readOnly && (
          <button className="link-btn" onClick={startEditing} style={{ marginTop: 8 }}>
            Редактировать
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="field">
        <label>Дата рождения</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <DiagnosisEditor value={dx} onChange={setDx} />
      <div className="field">
        <label>Анамнез</label>
        <textarea
          rows={4}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="История заболевания, наблюдения..."
        />
      </div>
      {error && <p className="hint dx-error">{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn-primary btn-inline" onClick={handleSave} disabled={saving}>
          {saving ? "Сохраняем..." : "Сохранить"}
        </button>
        <button className="link-btn" onClick={() => setEditing(false)}>
          Отмена
        </button>
      </div>
    </div>
  );
}
