import { redirect } from "next/navigation";
import { getCurrentPatient } from "@/lib/patientSession";
import { hasCurrentConsent } from "@/lib/telegramAuth";

// No home screen. The consent/onboarding gate runs here on the server, so
// opening /app (the home-screen start_url, the post-login target) lands on the
// right screen in one response instead of a client fetch plus a second
// navigation. The Mini App keeps the client gate in PatientHome: its auth
// comes from Telegram initData, which only exists in the browser.
export default async function PortalHome() {
  const patient = await getCurrentPatient();
  if (!patient) redirect("/app/login");
  if (!hasCurrentConsent(patient)) redirect("/app/consent");
  if (!patient.birthDate) redirect("/app/profile?onboarding=1");
  redirect("/app/progress"); // PATIENT_START_PATH (lib/patientPortal is a client module)
}
