"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Opens visit mode: from a planned appointment (encounterId) or a new visit now.
export default function StartVisitButton({
  patientId,
  encounterId,
  label = "Начать приём",
  className = "link-btn",
}: {
  patientId: string;
  encounterId?: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/visits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(encounterId ? { encounterId } : {}),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.id) {
      setError(d.error || "Не удалось начать приём");
      setBusy(false);
      return;
    }
    router.push(`/dashboard/patients/${patientId}/visit/${d.id}`);
  }

  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={start}>
        {busy ? "Открываю…" : label}
      </button>
      {error && <span className="error-text">{error}</span>}
    </>
  );
}
