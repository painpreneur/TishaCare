import type { Metadata, Viewport } from "next";
import Script from "next/script";
import PatientShell from "@/components/patient/PatientShell";
import TelegramViewport from "@/components/miniapp/TelegramViewport";
import "../globals.css";

export const metadata: Metadata = {
  title: "TishaCare",
};

// No pinch zoom and no auto-zoom when a text field gets focus (iOS zooms in on
// inputs and leaves the page zoomed). The app sets its own text size.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

// Root layout of the Telegram Mini App (a separate root from app/(site), so
// moving between the two is a full page load; nothing links across).
// The Telegram SDK uses `beforeInteractive`, which Next only honours in a root
// layout: window.Telegram.WebApp must be ready when the client components
// mount, otherwise initData never gets sent.
export default function MiniAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
        <TelegramViewport />
        <div className="miniapp">
          <div className="miniapp-page">
            <PatientShell>{children}</PatientShell>
          </div>
        </div>
      </body>
    </html>
  );
}
