"use client";

import { useState } from "react";
import { SUPPORT_PRESETS, presetByKey } from "@/lib/supportScope";
import type { SupportedPerson } from "@/lib/supportLink";

// «Поддержать»: the supporter taps one ready-made phrase and the bot delivers
// it to the patient. No free text by design (no room for pressure or blame),
// and a small daily limit so it stays a gesture, not a stream.

function formatShort(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function SupportSendBox({
  patientName,
  messages,
  onSend,
}: {
  patientName: string;
  messages: NonNullable<SupportedPerson["messages"]>;
  onSend: (preset: string) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const left = Math.max(messages.limit - messages.sentToday, 0);

  async function send(key: string) {
    setBusy(key);
    setNote(null);
    const err = await onSend(key);
    setBusy(null);
    setNote(err ?? `Отправлено. ${patientName} получит это в Telegram.`);
  }

  return (
    <div className="support-send">
      <p className="support-history__title">Поддержать</p>
      {left > 0 ? (
        <div className="support-send__chips">
          {SUPPORT_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="support-send__chip"
              disabled={busy !== null}
              onClick={() => send(p.key)}
            >
              {p.emoji} {p.text}
            </button>
          ))}
        </div>
      ) : (
        <p className="hint" style={{ margin: 0 }}>
          На сегодня достаточно, этого уже много значит. Завтра можно снова.
        </p>
      )}
      {note && <p className="support-send__note">{note}</p>}
      {messages.recent.length > 0 && (
        <ul className="support-send__recent">
          {messages.recent.map((m) => {
            const p = presetByKey(m.preset);
            return (
              <li key={m.createdAt}>
                {p ? `${p.emoji} ${p.text}` : m.preset} · {formatShort(m.createdAt)}
                {m.thanked && <span className="support-send__thanks"> ❤️ спасибо</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
