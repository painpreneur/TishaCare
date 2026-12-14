"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { miniAppAuthHeaders } from "@/lib/miniappClient";
import { usePatientBasePath } from "@/lib/patientPortal";
import AchievementToast from "./AchievementToast";
import PatientToday from "./PatientToday";
import { useTypingMode } from "@/lib/useTypingMode";

// Patient app chrome shared by /miniapp and /app: there is no home screen.
// Top row: «План на трудный момент» (left, one tap from any screen, a clinical
// requirement) and «Мои врачи и близкие» (right). Bottom bar in the thumb zone with the
// record action in the middle: «＋» opens a sheet with Чек-ин / Сон / Мысль.
// From 1024px wide (width only, not device type) the same shell lays out as a
// left menu plus a wider centre column; from 1280px a «Сегодня» column joins
// on the right. Both navs are rendered and CSS shows
// one of them, so the phone markup and behaviour stay exactly as they were.

type Tab = { path: string; icon: string; label: string };

const LEFT_TABS: Tab[] = [
  { path: "/discoveries", icon: "🧭", label: "Открытия" },
  { path: "/tests", icon: "📋", label: "Опросники" },
];
const RIGHT_TABS: Tab[] = [
  { path: "/progress", icon: "📈", label: "Динамика" },
  { path: "/medications", icon: "💊", label: "Лекарства" },
];

const RECORD_ACTIONS: { path: string; icon: string; title: string; desc: string }[] = [
  { path: "/checkin", icon: "📝", title: "Чек-ин", desc: "Отметить состояние" },
  { path: "/sleep", icon: "😴", title: "Сон", desc: "Когда лёг и когда встал" },
  { path: "/thoughts", icon: "📓", title: "Мысль", desc: "Записать, что беспокоит" },
];

// Left menu order on a wide screen: Динамика is the start screen.
const SIDE_TABS: Tab[] = [RIGHT_TABS[0], ...LEFT_TABS, RIGHT_TABS[1]];

// Screens that run before the patient is set up, or need the whole screen.
const BARE_PATHS = ["", "/intro", "/consent", "/cognitive-test"];

export default function PatientShell({ children }: { children: ReactNode }) {
  const base = usePatientBasePath();
  const pathname = usePathname() ?? "";
  const sub = pathname.slice(base.length);

  // Mini App local testing carries ?devTelegramId; read after mount so the
  // server and first client render agree.
  const [devQuery, setDevQuery] = useState("");
  const [onboarding, setOnboarding] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [doctorDot, setDoctorDot] = useState(false);
  // Keyboard up on a phone: the tab bar steps aside until it closes.
  const typing = useTypingMode();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const dev = params.get("devTelegramId");
    setDevQuery(dev ? `?devTelegramId=${encodeURIComponent(dev)}` : "");
    setOnboarding(params.get("onboarding") === "1");
    setSheetOpen(false);
  }, [pathname]);

  // Supporter screens (/support/*) belong to a relative, not the patient: no
  // patient tab bar, and no patient-only fetches below.
  const bare =
    BARE_PATHS.includes(sub) || (sub === "/profile" && onboarding) || sub === "/support" || sub.startsWith("/support/");

  useEffect(() => {
    if (bare) return;
    let active = true;
    fetch("/api/miniapp/doctor-notes", { headers: miniAppAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setDoctorDot((d.notes ?? []).some((n: { read?: boolean }) => !n.read));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bare, pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheetOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  if (bare) return <>{children}</>;

  const href = (path: string) => `${base}${path}${devQuery}`;
  const isActive = (path: string) => sub === path || sub.startsWith(`${path}/`);
  const recordActive = RECORD_ACTIONS.some((a) => isActive(a.path));

  const tab = (t: Tab) => (
    <Link
      key={t.path}
      href={href(t.path)}
      className={`patient-tab${isActive(t.path) ? " is-active" : ""}`}
      aria-current={isActive(t.path) ? "page" : undefined}
    >
      <span className="patient-tab__icon" aria-hidden>
        {t.icon}
      </span>
      <span className="patient-tab__label">{t.label}</span>
    </Link>
  );

  const sideLink = (t: Tab, extra?: ReactNode) => (
    <Link
      key={t.path}
      href={href(t.path)}
      className={`patient-side__link${isActive(t.path) ? " is-active" : ""}`}
      aria-current={isActive(t.path) ? "page" : undefined}
    >
      <span className="patient-side__icon" aria-hidden>
        {t.icon}
      </span>
      <span className="patient-side__label">{t.label}</span>
      {extra}
    </Link>
  );

  return (
    <div className="patient-shell">
      <aside className="patient-side" aria-label="Меню">
        <button
          type="button"
          className={`patient-side__record${recordActive || sheetOpen ? " is-active" : ""}`}
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen((o) => !o)}
        >
          <span className="patient-side__plus" aria-hidden>
            {sheetOpen ? "×" : "+"}
          </span>
          Сделать запись
        </button>
        {sheetOpen && (
          <div className="patient-side__record-list">
            {RECORD_ACTIONS.map((a) => (
              <Link
                key={a.path}
                href={href(a.path)}
                className={`patient-side__record-item${isActive(a.path) ? " is-active" : ""}`}
              >
                <span className="patient-sheet__icon" aria-hidden>
                  {a.icon}
                </span>
                <span>
                  <span className="patient-sheet__name">{a.title}</span>
                  <span className="patient-sheet__desc">{a.desc}</span>
                </span>
              </Link>
            ))}
          </div>
        )}

        <nav className="patient-side__nav" aria-label="Разделы">
          {SIDE_TABS.map((t) => sideLink(t))}
        </nav>

        <Link
          href={href("/safety")}
          className={`patient-side__safety${isActive("/safety") ? " is-active" : ""}`}
          aria-current={isActive("/safety") ? "page" : undefined}
        >
          <span className="patient-side__icon" aria-hidden>
            🛟
          </span>
          План на трудный момент
        </Link>

        <div className="patient-side__bottom">
          {sideLink(
            { path: "/care", icon: "🤝", label: "Мои врачи и близкие" },
            doctorDot && <span className="patient-side__dot" aria-label="есть новое сообщение" />,
          )}
          {sideLink({ path: "/profile", icon: "⚙️", label: "Профиль и настройки" })}
        </div>
      </aside>

      <div className="patient-topbar">
        <Link
          href={href("/safety")}
          className={`patient-topbar__safety${isActive("/safety") ? " is-active" : ""}`}
        >
          План на трудный момент
        </Link>
        <Link
          href={href("/care")}
          className={`patient-topbar__doctors${isActive("/care") ? " is-active" : ""}`}
        >
          Мои врачи и близкие
          {doctorDot && <span className="patient-dot" aria-label="есть новое сообщение" />}
        </Link>
      </div>

      <div className="patient-main">{children}</div>

      <PatientToday href={href} refreshKey={pathname} />

      <AchievementToast />

      {sheetOpen && (
        <div className="patient-sheet-backdrop" onClick={() => setSheetOpen(false)}>
          <div
            className="patient-sheet"
            role="dialog"
            aria-label="Сделать запись"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="patient-sheet__title">Сделать запись</p>
            {RECORD_ACTIONS.map((a) => (
              <Link key={a.path} href={href(a.path)} className="patient-sheet__item">
                <span className="patient-sheet__icon" aria-hidden>
                  {a.icon}
                </span>
                <span>
                  <span className="patient-sheet__name">{a.title}</span>
                  <span className="patient-sheet__desc">{a.desc}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <nav className={"patient-tabbar" + (typing ? " is-hidden" : "")} aria-label="Разделы" aria-hidden={typing || undefined}>
        {LEFT_TABS.map(tab)}
        <button
          type="button"
          className={`patient-tab patient-tab--record${recordActive || sheetOpen ? " is-active" : ""}`}
          aria-expanded={sheetOpen}
          aria-label="Сделать запись"
          onClick={() => setSheetOpen((o) => !o)}
        >
          <span className="patient-tab__plus" aria-hidden>
            {sheetOpen ? "×" : "+"}
          </span>
        </button>
        {RIGHT_TABS.map(tab)}
      </nav>
    </div>
  );
}
