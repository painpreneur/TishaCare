import PatientHome from "@/components/patient/PatientHome";

// No home screen: PatientHome runs the consent/onboarding gate and opens «Динамика».
export default function MiniAppHome() {
  return <PatientHome />;
}
