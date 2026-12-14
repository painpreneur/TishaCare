"use client";

import { useCallback, useEffect, useState } from "react";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import BackLink from "@/components/miniapp/BackLink";
import SupportSignalCard from "@/components/support/SupportSignalCard";

// «Близкие», patient side (/miniapp/people, /app/people): invite a relative or
// friend by a one-time Telegram link, see who accepted, pause or turn off.
// Stage 1: the supporter sees only whether the patient checks in.

interface Link {
  id: string;
  label: string;
  status: "invited" | "active" | "paused";
  supporterName: string | null;
  supporterUsername: string | null;
  inviteExpired: boolean;
  inviteExpiresAt: string | null;
  lastSeenAt: string | null;
}

interface FreshInvite {
  id: string;
  label: string;
  url: string;
  expiresAt: string;
}

const PREVIEW_DAYS = [true, true, false, true, true, true, false].map((checkedIn, i) => ({
  date: String(i),
  checkedIn,
}));

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

export default function SupportPeoplePanel() {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [label, setLabel] = useState("");
  const [consent, setConsent] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [fresh, setFresh] = useState<FreshInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    fetch("/api/miniapp/support-links", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setLinks(d.links))
      .catch(() => setError("Не удалось загрузить список"));
  }, []);

  useEffect(load, [load]);

  async function create() {
    setCreating(true);
    setError(null);
    const res = await fetch("/api/miniapp/support-links", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ label, consent }),
    });
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) {
      setError(data.error || "Не удалось создать приглашение");
      return;
    }
    setFresh({ id: data.id, label: label.trim(), url: data.url, expiresAt: data.expiresAt });
    setLabel("");
    setConsent(false);
    setFormOpen(false);
    setCopied(false);
    load();
  }

  async function act(link: Link, action: "pause" | "resume" | "revoke" | "reissue") {
    if (action === "revoke" && !window.confirm(`Отключить доступ для «${link.label}»?`)) return;
    setBusy(link.id);
    setError(null);
    const res = await fetch(`/api/miniapp/support-links/${link.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...miniAppAuthHeaders() },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Не получилось");
      return;
    }
    if (action === "reissue" && data.url) {
      setFresh({ id: link.id, label: link.label, url: data.url, expiresAt: data.expiresAt });
      setCopied(false);
    }
    if (action === "revoke" && fresh?.id === link.id) setFresh(null);
    load();
  }

  function share(invite: FreshInvite) {
    const text = "Хочу, чтобы ты видел(а), как у меня дела. Открой ссылку, это приглашение в TishaCare.";
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(invite.url)}&text=${encodeURIComponent(text)}`;
    const tg = window.Telegram?.WebApp;
    if (tg?.initData && tg.openTelegramLink) {
      tg.openTelegramLink(shareUrl);
    } else if (navigator.share) {
      navigator.share({ text, url: invite.url }).catch(() => {});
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
      <div className="field">
        <label htmlFor="support-label">Кого приглашаете</label>
        <input
          id="support-label"
          value={label}
          maxLength={40}
          placeholder="Например, Мама или Аня"
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>

      <p className="hint" style={{ marginBottom: 8 }}>Так это увидит близкий человек:</p>
      <SupportSignalCard
        preview
        person={{
          id: "preview",
          patientName: "Вы",
          status: "active",
          signal: {
            checkedInToday: false,
            lastCheckInAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
            days: PREVIEW_DAYS,
          },
        }}
      />

      <label className="support-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        Я понимаю, что этот человек будет видеть, в какие дни я делал(а) отметки. Настроение, записи и
        лекарства ему не видны.
      </label>

      {error && <p className="error-text">{error}</p>}
      <button className="btn-primary btn-block" onClick={create} disabled={creating || !label.trim() || !consent}>
        {creating ? "Создаём..." : "Создать приглашение"}
      </button>
    </>
  );

  return (
    <div>
      <BackLink />
      <div className="miniapp-card">
        <h1>Близкие</h1>
        <p className="hint" style={{ marginTop: 0 }}>
          Пригласите тех, кто хочет быть рядом: родных, партнёра, друга. Они увидят только, делали ли вы
          отметки, и смогут заметить, если вы пропали. Доступ можно приостановить или отключить в любой
          момент.
        </p>

        {fresh && (
          <div className="support-fresh">
            <p className="care-link-name" style={{ margin: 0 }}>Приглашение для «{fresh.label}» готово</p>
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
            {links.map((l) => (
              <li key={l.id}>
                <div className="care-link-name">{l.label}</div>
                <div className="hint">
                  {l.status === "invited" &&
                    (l.inviteExpired ? "Приглашение устарело" : "Ждём, когда откроет приглашение")}
                  {l.status === "active" && "Видит ваши отметки"}
                  {l.status === "paused" && "Доступ приостановлен"}
                  {l.status !== "invited" &&
                    (l.supporterName || l.supporterUsername) &&
                    ` · ${[l.supporterName, l.supporterUsername && `@${l.supporterUsername}`]
                      .filter(Boolean)
                      .join(", ")}`}
                </div>
                {l.lastSeenAt && l.status !== "invited" && (
                  <div className="hint">Заглядывал(а) {formatDateTime(l.lastSeenAt)}</div>
                )}
                <div className="care-link-actions">
                  {l.status === "invited" && (
                    <button className="link-btn" disabled={busy === l.id} onClick={() => act(l, "reissue")}>
                      Новая ссылка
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
              </li>
            ))}
          </ul>
        )}
        {links !== null && links.length > 0 && !formOpen && error && <p className="error-text">{error}</p>}
      </div>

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
