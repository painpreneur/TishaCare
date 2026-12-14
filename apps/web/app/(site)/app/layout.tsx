import type { Metadata, Viewport } from "next";

// Patient web portal as an installable home-screen app. Without a manifest iOS
// guesses the app's scope from the page it was added from and shows every other
// /app screen in its "left the app" browser chrome (close, address, toolbar).
// The manifest pins the scope to all of /app/. It lives under /pwa, not /app,
// because middleware sends unauthenticated /app/* requests to the login page.
export const metadata: Metadata = {
  manifest: "/pwa/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "TishaCare",
    statusBarStyle: "default",
  },
  icons: {
    apple: [{ url: "/pwa/tisha-sky-180.png", sizes: "180x180" }],
  },
};

// Patient portal on a phone: no pinch zoom and no auto-zoom on text fields,
// same as the Mini App.
export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function PatientAppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
