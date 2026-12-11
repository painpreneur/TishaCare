import type { Metadata } from "next";
import "../globals.css";

// Root layout for everything except the Telegram Mini App (landing, doctor
// panel, patient web portal). The Mini App has its own root layout in
// app/miniapp/layout.tsx because it alone needs telegram.org's SDK, loaded
// before hydration; keeping that script out of here means the web portal and
// the landing never wait on telegram.org (slow or blocked for some users).
export const metadata: Metadata = {
  title: "TishaCare: панель врача",
  description: "Мониторинг пациентов с БАР",
};

export default function SiteRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
