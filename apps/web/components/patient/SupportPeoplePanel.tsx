"use client";

import { useCallback, useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import BackLink from "@/components/miniapp/BackLink";
import SupportSignalCard, { type SupportedPersonView } from "@/components/support/SupportSignalCard";
import {
  NO_ALERTS,
  SUPPORT_ALERT_GAP_DAYS,
  presetByKey,
  SUPPORT_HISTORY_DAYS,
  SUPPORT_NEVER_VISIBLE,
  SUPPORT_SCOPES,
  SUPPORT_SCOPE_META,
  describeAlerts,
  normalizeAlerts,
  scopeIncludes,
  scopeSees,
  type SupportAlerts,
  type SupportScope,
} from "@/lib/supportScope";

// «Близкие», patient side (/miniapp/people, /app/people): invite a relative or
// friend by a one-time Telegram link at a chosen level of access, see who
// accepted, change the level, pause or turn off. Each level shows a preview of
// exactly what the supporter will see, built from made-up data.

interface Link {
  id: string;
  label: string;
  status: "invited" | "active" | "paused";
  scope: SupportScope;
  supporterName: string | null;
  supporterUsername: string | null;
  inviteExpired: boolean;
  inviteExpiresAt: string | null;
  lastSeenAt: string | null;
  alerts: SupportAlerts;
  messagesEnabled: boolean;
}

interface ReceivedMessage {
  id: string;
  from: string;
  preset: string;
  createdAt: string;
  isNew: boolean;
  thanked: boolean;
}

interface FreshInvite {
  id: string;
  label: string;
  url: string;
  expiresAt: string;
}

const DAY = 24 * 60 * 60 * 1000;
const PREVIEW_SIGNAL = [true, true, false, true, true, true, false];
const PREVIEW_MOOD = [0, 1, 0.5, null, 0, -0.5, -1, -1, null, 0, 0.5, 0, 1, null];
const PREVIEW_SLEEP = [7.5, 8, 7, null, 6.5, 6, 5, 5.5, null, 7, 8, 7.5, 7, null];
const PREVIEW_MEDS = ["yes", "yes", "yes", null, "yes", "partial", "no", "yes", null, "yes", "yes", "yes", "yes", null];

function previewPerson(scope: SupportScope): SupportedPersonView {
  const now = Date.now();
  const iso = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString().slice(0, 10);
  const mood = scopeIncludes(scope, "mood");
  const extended = scopeIncludes(scope, "extended");
  return {
    id: "preview",
    patientName: "Вы",
    status: "active",
    scope,
    alerts: NO_ALERTS,
    messages: null,
    signal: {
      checkedInToday: false,
      lastCheckInAt: new Date(now - 26 * 60 * 60 * 1000).toISOString(),
      days: PREVIEW_SIGNAL.map((checkedIn, i) => ({ date: iso(6 - i), checkedIn })),
    },
    history: mood
      ? PREVIEW_MOOD.map((m, i) => ({
          date: iso(SUPPORT_HISTORY_DAYS - 1 - i),
          mood: m,
          moodMin: m == null ? null : m - (i % 3 === 0 ? 0.5 : 0),
          moodMax: m == null ? null : m + (i % 4 === 0 ? 0.5 : 0),
          sleepHours: PREVIEW_SLEEP[i],
          meds: extended ? PREVIEW_MEDS[i] : null,
        }))
      : null,
    sleep: mood ? { usualHours: 7.5, recentHours: 7.3, recentNights: 2, state: "usual" } : null,
    hasMeds: extended,
    safetyPlan: extended
      ? {
          warningSigns: "Перестаю спать, отменяю встречи.",
          copingSteps: "Прогулка, тёплый душ, позвонить сестре.",
          contacts: "Сестра, врач.",
        }
      : null,
  };
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

function ScopePicker({
  value,
  onChange,
  name,
}: {
  value: SupportScope;
  onChange: (s: SupportScope) => void;
  name: string;
}) {
  return (
    <div className="support-scope-picker" role="radiogroup" aria-label="Уровень доступа">
      {SUPPORT_SCOPES.map((s) => (
        <label key={s} className={`support-scope${value === s ? " is-selected" : ""}`}>
          <input type="radio" name={name} checked={value === s} onChange={() => onChange(s)} />
          <span>
            <span className="support-scope__title">{SUPPORT_SCOPE_META[s].title}</span>
            <span className="support-scope__desc">{SUPPORT_SCOPE_META[s].short}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function ConsentCheckbox({
  scope,
  checked,
  onChange,
  invalid = false,
}: {
  scope: SupportScope;
  checked: boolean;
  onChange: (v: boolean) => void;
  invalid?: boolean;
}) {
  return (
    <label className={"support-consent" + (invalid && !checked ? " is-invalid" : "")}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Я понимаю, что этот человек будет видеть: {scopeSees(scope).join("; ")}. {SUPPORT_NEVER_VISIBLE}
      </span>
    </label>
  );
}

function AlertsPicker({
  scope,
  value,
  onChange,
}: {
  scope: SupportScope;
  value: SupportAlerts;
  onChange: (a: SupportAlerts) => void;
}) {
  const moodOk = scopeIncludes(scope, "mood");
  const medsOk = scopeIncludes(scope, "extended");
  return (
    <div className="support-alerts">
      <p className="support-form-label">Сообщения близкому в боте</p>
      <p className="hint" style={{ margin: "0 0 8px" }}>
        Тиша напишет этому человеку, если что-то идёт не так, чтобы он мог поддержать. Всё выключено, пока вы не
        включите.
      </p>
      <label className="support-consent">
        <input
          type="checkbox"
          checked={value.noCheckinDays != null}
          onChange={(e) => onChange({ ...value, noCheckinDays: e.target.checked ? 3 : null })}
        />
        <span>
          Если нет отметок
          {value.noCheckinDays != null && (
            <select
              className="support-alerts__days"
              value={value.noCheckinDays}
              onChange={(e) => onChange({ ...value, noCheckinDays: Number(e.target.value) })}
            >
              {SUPPORT_ALERT_GAP_DAYS.map((d) => (
                <option key={d} value={d}>
                  {d} {d === 5 ? "дней" : "дня"}
                </option>
              ))}
            </select>
          )}
        </span>
      </label>
      <label className={`support-consent${moodOk ? "" : " is-disabled"}`}>
        <input
          type="checkbox"
          disabled={!moodOk}
          checked={moodOk && value.lowMood}
          onChange={(e) => onChange({ ...value, lowMood: e.target.checked })}
        />
        <span>
          Если настроение снижено 3 дня подряд
          {!moodOk && <span className="support-alerts__note">нужен уровень «Настроение и сон»</span>}
        </span>
      </label>
      <label className={`support-consent${medsOk ? "" : " is-disabled"}`}>
        <input
          type="checkbox"
          disabled={!medsOk}
          checked={medsOk && value.missedMeds}
          onChange={(e) => onChange({ ...value, missedMeds: e.target.checked })}
        />
        <span>
          Если 3 дня подряд пропущена большая часть приёмов лекарств
          {!medsOk && <span className="support-alerts__note">нужен уровень «Расширенный»</span>}
        </span>
      </label>
      <label className={`support-consent${moodOk ? "" : " is-disabled"}`}>
        <input
          type="checkbox"
          disabled={!moodOk}
          checked={moodOk && value.shortSleep}
          onChange={(e) => onChange({ ...value, shortSleep: e.target.checked })}
        />
        <span>
          Если сон намного меньше обычного 2 ночи подряд
          {!moodOk && <span className="support-alerts__note">нужен уровень «Настроение и сон»</span>}
        </span>
      </label>
    </div>
  );
}

const sameAlerts = (a: SupportAlerts, b: SupportAlerts) =>
  a.noCheckinDays === b.noCheckinDays &&
  a.lowMood === b.lowMood &&
  a.missedMeds === b.missedMeds &&
  a.shortSleep === b.shortSleep;

export default function SupportPeoplePanel() {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [received, setReceived] = useState<ReceivedMessage[]>([]);
  const [shareWithDoctor, setShareWithDoctor] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [label, setLabel] = useState("");
  const [scope, setScope] = useState<SupportScope>("signal");
  const [alerts, setAlerts] = useState<SupportAlerts>(NO_ALERTS);
  const [consent, setConsent] = useState(false);
  const [creating, setCreating] = useState(false);
  // Set by a press of «Создать приглашение» with gaps: lights up what's missing.
  const [tried, setTried] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [fresh, setFresh] = useState<FreshInvite | null>(null);
  const [copied, setCopied] = useState(false);

  // Changing the level of one existing link.
  const [editing, setEditing] = useState<string | null>(null);
  const [editScope, setEditScope] = useState<SupportScope>("signal");
  const [editConsent, setEditConsent] = useState(false);
  const [editAlerts, setEditAlerts] = useState<SupportAlerts>(NO_ALERTS);

  const load = useCallback(() => {
    fetch("/api/miniapp/support-links", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setLinks(d.links);
        setShareWithDoctor(Boolean(d.shareWithDoctor));
        // Keep the "new" highlight from the first load: the GET marks them read.
        setReceived((prev) => {
          const wasNew = new Set(prev.filter((m) => m.isNew).map((m) => m.id));
          return (d.messages ?? []).map((m: ReceivedMessage) => ({ ...m, isNew: m.isNew || wasNew.has(m.id) }));
        });
      })
      .catch(() => setError("Не удалось загрузить список"));
  }, []);

  useEffect(load, [load]);

  async function create() {
    setTried(true);
    if (!label.trim() || !consent) {
      setError(!label.trim() ? "Напишите, кого вы приглашаете" : "Отметьте, что понимаете, что увидит близкий");
      const target = document.getElementById(!label.trim() ? "support-label" : "support-consent-new");
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (!label.trim()) target?.focus({ preventScroll: true });
      return;
    }
    setCreating(true);
    setError(null);
    const res = await fetch("/api/miniapp/support-links", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ label, consent, scope, alerts: normalizeAlerts(scope, alerts) }),
    });
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) {
      setError(data.error || "Не удалось создать приглашение");
      return;
    }
    setFresh({ id: data.id, label: label.trim(), url: data.url, expiresAt: data.expiresAt });
    setLabel("");
    setScope("signal");
    setAlerts(NO_ALERTS);
    setConsent(false);
    setTried(false);
    setFormOpen(false);
    setCopied(false);
    load();
  }

  async function post(link: Link, body: Record<string, unknown>) {
    setBusy(link.id);
    setError(null);
    const res = await fetch(`/api/miniapp/support-links/${link.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Не получилось");
      return null;
    }
    return data;
  }

  async function act(link: Link, action: "pause" | "resume" | "revoke" | "reissue") {
    if (action === "revoke" && !window.confirm(`Отключить доступ для «${link.label}»?`)) return;
    const data = await post(link, { action });
    if (!data) return;
    if (action === "reissue" && data.url) {
      setFresh({ id: link.id, label: link.label, url: data.url, expiresAt: data.expiresAt });
      setCopied(false);
    }
    if (action === "revoke" && fresh?.id === link.id) setFresh(null);
    load();
  }

  async function toggleShare(next: boolean) {
    setShareBusy(true);
    const res = await fetch("/api/miniapp/support-links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ shareWithDoctor: next }),
    });
    setShareBusy(false);
    if (res.ok) setShareWithDoctor(next);
  }

  async function setMessages(link: Link, enabled: boolean) {
    const data = await post(link, { action: "messages", enabled });
    if (data) load();
  }

  function startEdit(link: Link) {
    setEditing(link.id);
    setEditScope(link.scope);
    setEditAlerts(link.alerts);
    setEditConsent(false);
    setError(null);
  }

  async function saveScope(link: Link) {
    const data = await post(link, {
      action: "scope",
      scope: editScope,
      consent: editConsent,
      alerts: normalizeAlerts(editScope, editAlerts),
    });
    if (!data) return;
    setEditing(null);
    load();
  }

  function share(invite: FreshInvite) {
    // Text first, link last. Telegram's share sheet always puts the `url`
    // parameter above `text`, so the whole message goes into `url`.
    const message = `Хочу, чтобы ты видел(а), как у меня дела. Открой ссылку, это приглашение в TishaCare.\n\n${invite.url}`;
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(message)}`;
    const tg = window.Telegram?.WebApp;
    if (tg?.initData && tg.openTelegramLink) {
      tg.openTelegramLink(shareUrl);
    } else if (navigator.share) {
      navigator.share({ text: message }).catch(() => {});
    } else {
      window.open(shareUrl, "_blank", "noopener");
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // clipboard blocked: the link is on screen to copy by hand
    }
  }

  const inviteForm = (
    <>
      <div className={"field" + (tried && !label.trim() ? " is-invalid" : "")}>
        <label htmlFor="support-label">Кого приглашаете</label>
        <input
          id="support-label"
          value={label}
          maxLength={40}
          placeholder="Например, Мама или Аня"
          aria-invalid={tried && !label.trim()}
          onChange={(e) => {
            setLabel(e.target.value);
            if (error) setError(null);
          }}
        />
        {tried && !label.trim() && <p className="field-error">Обязательное поле</p>}
      </div>

      <p className="support-form-label">Что будет видно</p>
      <ScopePicker
        value={scope}
        name="support-scope-new"
        onChange={(s) => {
          setScope(s);
          setConsent(false);
        }}
      />

      <p className="hint" style={{ margin: "12px 0 8px" }}>
        Так это увидит близкий человек:
      </p>
      <SupportSignalCard preview person={previewPerson(scope)} />

      <AlertsPicker scope={scope} value={normalizeAlerts(scope, alerts)} onChange={setAlerts} />

      <div id="support-consent-new">
        <ConsentCheckbox
          scope={scope}
          checked={consent}
          invalid={tried}
          onChange={(v) => {
            setConsent(v);
            if (error) setError(null);
          }}
        />
      </div>

      {error && <p className="error-text">{error}</p>}
      <button className="btn-primary btn-block" onClick={create} disabled={creating}>
        {creating ? "Создаём..." : "Создать приглашение"}
      </button>
    </>
  );

  return (
    <div>
      <BackLink />
      {received.length > 0 && (
        <div className="miniapp-card support-received" style={{ marginBottom: 16 }}>
          <h2>Знаки поддержки</h2>
          <ul className="support-received__list">
            {received.map((m) => {
              const p = presetByKey(m.preset);
              return (
                <li key={m.id} className={m.isNew ? "is-new" : undefined}>
                  <span className="support-received__emoji" aria-hidden>
                    {p?.emoji ?? "💛"}
                  </span>
                  <span>
                    <span className="care-link-name">{m.from}</span>: «{p?.text ?? m.preset}»
                    <span className="hint support-received__time">
                      {formatDateTime(m.createdAt)}
                      {m.thanked && " · вы ответили ❤️"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="miniapp-card">
        <h1>Близкие</h1>
        <p className="hint" style={{ marginTop: 0 }}>
          Пригласите тех, кто хочет быть рядом: родных, партнёра, друга. Вы сами выбираете, что им видно, и
          можете приостановить или отключить доступ в любой момент.
        </p>

        {fresh && (
          <div className="support-fresh">
            <p className="care-link-name" style={{ margin: 0 }}>
              Приглашение для «{fresh.label}» готово
            </p>
            <p className="hint" style={{ marginTop: 4 }}>
              Отправьте ссылку этому человеку. Она сработает один раз и действует до{" "}
              {formatDateTime(fresh.expiresAt)}. Если её откроет кто-то другой, бот пришлёт вам сообщение и
              доступ можно будет отключить.
            </p>
            <div className="support-fresh__actions">
              <button className="btn-primary btn-inline" onClick={() => share(fresh)}>
                Отправить в Telegram
              </button>
              <button className="link-btn" onClick={() => copy(fresh.url)}>
                {copied ? "Скопировано" : "Скопировать ссылку"}
              </button>
            </div>
            <p className="support-fresh__url">{fresh.url}</p>
          </div>
        )}

        {links === null ? (
          !error && <p className="empty">Загрузка...</p>
        ) : links.length === 0 && !formOpen ? (
          inviteForm
        ) : (
          <ul className="care-link-list">
            {links.map((l) => {
              const widening = !scopeIncludes(l.scope, editScope);
              return (
                <li key={l.id}>
                  <div className="care-link-name">{l.label}</div>
                  <div className="hint">
                    {l.status === "invited" &&
                      (l.inviteExpired ? "Приглашение устарело" : "Ждём, когда откроет приглашение")}
                    {l.status === "active" && `Доступ: «${SUPPORT_SCOPE_META[l.scope].title}»`}
                    {l.status === "paused" && "Доступ приостановлен"}
                    {l.status !== "invited" &&
                      (l.supporterName || l.supporterUsername) &&
                      ` · ${[l.supporterName, l.supporterUsername && `@${l.supporterUsername}`]
                        .filter(Boolean)
                        .join(", ")}`}
                  </div>
                  {l.status === "invited" && (
                    <div className="hint">Уровень: «{SUPPORT_SCOPE_META[l.scope].title}»</div>
                  )}
                  {describeAlerts(l.alerts).length > 0 && (
                    <div className="hint">Сообщения: {describeAlerts(l.alerts).join(", ")}</div>
                  )}
                  {l.lastSeenAt && l.status !== "invited" && (
                    <div className="hint">Заглядывал(а) {formatDateTime(l.lastSeenAt)}</div>
                  )}
                  {l.status !== "invited" && editing !== l.id && (
                    <label className="support-consent support-mute">
                      <input
                        type="checkbox"
                        checked={l.messagesEnabled}
                        disabled={busy === l.id}
                        onChange={(e) => setMessages(l, e.target.checked)}
                      />
                      <span>Принимать знаки поддержки</span>
                    </label>
                  )}

                  {editing === l.id ? (
                    <div className="support-scope-edit">
                      <ScopePicker
                        value={editScope}
                        name={`support-scope-${l.id}`}
                        onChange={(s) => {
                          setEditScope(s);
                          setEditConsent(false);
                        }}
                      />
                      <p className="hint" style={{ margin: "12px 0 8px" }}>
                        Так это увидит «{l.label}»:
                      </p>
                      <SupportSignalCard preview person={previewPerson(editScope)} />
                      <AlertsPicker
                        scope={editScope}
                        value={normalizeAlerts(editScope, editAlerts)}
                        onChange={setEditAlerts}
                      />
                      {widening && (
                        <ConsentCheckbox scope={editScope} checked={editConsent} onChange={setEditConsent} />
                      )}
                      {error && <p className="error-text">{error}</p>}
                      <div className="care-link-actions" style={{ alignItems: "center" }}>
                        <button
                          className="btn-primary btn-inline"
                          disabled={
                            busy === l.id ||
                            (editScope === l.scope &&
                              sameAlerts(normalizeAlerts(editScope, editAlerts), l.alerts)) ||
                            (widening && !editConsent)
                          }
                          onClick={() => saveScope(l)}
                        >
                          Сохранить
                        </button>
                        <button className="link-btn" onClick={() => setEditing(null)}>
                          Отмена
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="care-link-actions support-link-actions">
                      {l.status === "invited" && (
                        <button className="link-btn" disabled={busy === l.id} onClick={() => act(l, "reissue")}>
                          Новая ссылка
                        </button>
                      )}
                      {l.status !== "paused" && (
                        <button className="link-btn" disabled={busy === l.id} onClick={() => startEdit(l)}>
                          Изменить доступ
                        </button>
                      )}
                      {l.status === "active" && (
                        <button className="link-btn" disabled={busy === l.id} onClick={() => act(l, "pause")}>
                          Приостановить
                        </button>
                      )}
                      {l.status === "paused" && (
                        <button className="link-btn" disabled={busy === l.id} onClick={() => act(l, "resume")}>
                          Возобновить
                        </button>
                      )}
                      <button className="link-btn danger" disabled={busy === l.id} onClick={() => act(l, "revoke")}>
                        {l.status === "invited" ? "Отменить" : "Отключить"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {links !== null && links.length > 0 && !formOpen && !editing && error && (
          <p className="error-text">{error}</p>
        )}
      </div>

      {links !== null && links.some((l) => l.status !== "invited") && (
        <div className="miniapp-card" style={{ marginTop: 16 }}>
          <h2>Ваш врач</h2>
          <label className="support-consent" style={{ marginBottom: 4 }}>
            <input
              type="checkbox"
              checked={shareWithDoctor}
              disabled={shareBusy}
              onChange={(e) => toggleShare(e.target.checked)}
            />
            <span>
              Показывать врачу, кто из близких подключён (как вы их назвали, уровень доступа) и когда вы просили о
              поддержке
            </span>
          </label>
          <p className="hint" style={{ margin: 0 }}>
            Врачу полезно знать, что рядом с вами есть поддержка. Имена в Telegram и контакты близких врач не видит.
          </p>
        </div>
      )}

      {links !== null && links.length > 0 && (
        <div className="miniapp-card" style={{ marginTop: 16 }}>
          {formOpen ? (
            <>
              <h2>Пригласить ещё</h2>
              {inviteForm}
            </>
          ) : (
            <button className="btn-primary btn-inline" onClick={() => setFormOpen(true)}>
              Пригласить ещё
            </button>
          )}
        </div>
      )}
    </div>
  );
}
