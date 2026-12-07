import PatientShell from "@/components/patient/PatientShell";

export default function MiniAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="miniapp">
      <div className="miniapp-page">
        <PatientShell>{children}</PatientShell>
      </div>
    </div>
  );
}
