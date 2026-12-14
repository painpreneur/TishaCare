import { SAFETY_EMERGENCY_CONTACTS } from "@/lib/safetyPlan";

// «Как поддерживать»: short guidance for the supporter, shown on accept and on
// their home screen. Static copy; follows docs/COPY.md (no long dashes).
export default function SupportGuide() {
  return (
    <div className="miniapp-card" style={{ marginTop: 16 }}>
      <h2>Как поддерживать</h2>
      <ul className="support-guide">
        <li>Пропуск отметок не всегда значит, что что-то случилось. Иногда человек просто занят или устал.</li>
        <li>
          Если отметок нет несколько дней, напишите тепло и без упрёков: «Думаю о тебе, как ты?» лучше, чем
          «Почему не отмечаешься?».
        </li>
        <li>Не нужно контролировать. Сам факт, что вы рядом, уже поддержка.</li>
        <li>
          Если вы боитесь за жизнь человека прямо сейчас, не ждите:
          {SAFETY_EMERGENCY_CONTACTS.map((c) => (
            <span key={c.label} style={{ display: "block" }}>
              {c.label}: <strong>{c.value}</strong>
            </span>
          ))}
        </li>
      </ul>
    </div>
  );
}
