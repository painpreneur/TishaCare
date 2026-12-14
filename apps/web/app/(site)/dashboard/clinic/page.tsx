import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@tishacare/db";
import { getCurrentDoctor } from "@/lib/session";
import { isClinicAdmin } from "@/lib/doctorRole";
import { DOCTOR_VISIBLE_STATUSES } from "@/lib/careLink";
import { clinicLicenseInactive } from "@/lib/license";
import { listClinicInvites } from "@/lib/clinicInvite";
import { getClinicRetention, RETENTION_WINDOWS, type RetentionFigure } from "@/lib/retention";
import ClinicInvitePanel from "@/components/ClinicInvitePanel";
import DoctorRoleControls from "@/components/DoctorRoleControls";
import DoctorActivationControl from "@/components/DoctorActivationControl";

export default async function ClinicPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  if (!isClinicAdmin(doctor)) redirect("/dashboard");

  const clinicId = doctor.clinicId as string;
  const licenseInactive = clinicLicenseInactive(doctor);

  const [doctors, invites, retention] = await Promise.all([
    prisma.doctor.findMany({
      where: { clinicId },
      // active (deactivatedAt IS NULL) first — Postgres sorts NULLs first on DESC
      orderBy: [{ deactivatedAt: "desc" }, { role: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, email: true, role: true, deactivatedAt: true },
    }),
    listClinicInvites(clinicId),
    getClinicRetention(clinicId),
  ]);

  const [patientCounts, deactivatedLinks] = await Promise.all([
    prisma.careLink.groupBy({
      by: ["doctorId"],
      where: {
        doctorId: { in: doctors.map((d) => d.id) },
        status: { in: [...DOCTOR_VISIBLE_STATUSES] },
      },
      _count: { _all: true },
    }),
    prisma.careLink.findMany({
      where: {
        status: { in: [...DOCTOR_VISIBLE_STATUSES] },
        doctor: { clinicId, deactivatedAt: { not: null } },
      },
      select: { doctorId: true, patient: { select: { id: true, name: true } } },
      orderBy: { patient: { name: "asc" } },
    }),
  ]);

  const countByDoctor = new Map(patientCounts.map((c) => [c.doctorId, c._count._all]));
  const patientsByDeactivated = new Map<string, { id: string; name: string }[]>();
  for (const l of deactivatedLinks) {
    const arr = patientsByDeactivated.get(l.doctorId) ?? [];
    arr.push(l.patient);
    patientsByDeactivated.set(l.doctorId, arr);
  }

  const activeAdminCount = doctors.filter((d) => d.role === "admin" && !d.deactivatedAt).length;
  const pending = invites.filter((i) => !i.usedAt);
  const used = invites.filter((i) => i.usedAt);

  const totalClinicPatients = patientCounts.reduce((sum, c) => sum + c._count._all, 0);
  const clinicIsNew =
    doctors.length <= 1 && totalClinicPatients === 0 && pending.length === 0 && used.length === 0;

  return (
    <div className="page">
      <Link href="/dashboard" className="back-link">
        ← На дашборд
      </Link>
      <h2>{doctor.clinic?.name ?? "Клиника"}</h2>

      {clinicIsNew && (
        <div className="panel">
          <p className="hint" style={{ margin: 0 }}>
            Клиника создана. Чтобы начать приём пациентов: раздайте им код подключения (у каждого
            врача он свой — на дашборде и в «Настройках»), а коллег добавьте через приглашения ниже.
            Каждый приглашённый регистрируется по одноразовой ссылке и попадает в эту клинику как врач.
          </p>
        </div>
      )}

      {!clinicIsNew && (
        <div className="panel">
          <h3>Удержание пациентов</h3>
          <div className="retention-tiles">
            <RetentionTile
              label="Активны сейчас"
              figure={retention.activeNow}
              note="делали записи за последние 7 дней"
              empty="пока нет подключённых пациентов"
            />
            {RETENTION_WINDOWS.map((w) => (
              <RetentionTile
                key={w.key}
                label={w.label}
                figure={retention.cohorts[w.key]}
                note={`делали записи с ${w.fromDay + 1} по ${w.toDay} день после подключения`}
                empty={`появится, когда пройдёт ${w.toDay} дней с первого подключения`}
              />
            ))}
          </div>
          <p className="hint">
            Запись: отметка настроения, запись сна или ответ на напоминание о лекарстве. Каждый
            пациент считается с момента первого подключения к врачу клиники. Отключившиеся остаются
            в расчёте, поэтому цифры не завышены.
          </p>
        </div>
      )}

      <div className="panel">
        <h3>Врачи клиники ({doctors.length})</h3>
        <ul className="encounter-list">
          {doctors.map((d) => {
            const off = !!d.deactivatedAt;
            const covered = patientsByDeactivated.get(d.id) ?? [];
            return (
              <li key={d.id} style={off ? { opacity: 0.75 } : undefined}>
                <div className="encounter-head">
                  <strong>{d.name}</strong>
                  <span
                    className={`badge ${off ? "warn" : d.role === "admin" ? "ok" : "warn"}`}
                  >
                    {off ? "Отключён" : d.role === "admin" ? "Администратор" : "Врач"}
                  </span>
                </div>
                <p className="encounter-field">
                  <span className="encounter-field-label">{d.email}</span>
                  {" · "}
                  пациентов: {countByDoctor.get(d.id) ?? 0}
                  {(retention.byDoctor.get(d.id)?.eligible ?? 0) > 0 &&
                    `, активны за 7 дней: ${retention.byDoctor.get(d.id)!.retained}`}
                </p>

                {!off && (
                  <DoctorRoleControls
                    doctorId={d.id}
                    role={d.role}
                    isSelf={d.id === doctor.id}
                    lastAdmin={d.role === "admin" && activeAdminCount <= 1}
                  />
                )}
                {d.id !== doctor.id && (
                  <DoctorActivationControl
                    doctorId={d.id}
                    doctorName={d.name}
                    deactivated={off}
                    lastActiveAdmin={d.role === "admin" && !off && activeAdminCount <= 1}
                  />
                )}

                {off && covered.length > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <p className="encounter-field-label">Пациенты этого врача (доступны вам):</p>
                    <ul className="clinic-covered-patients">
                      {covered.map((p) => (
                        <li key={p.id}>
                          <Link href={`/dashboard/patients/${p.id}`}>{p.name}</Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="panel">
        <h3>Приглашения</h3>
        {licenseInactive ? (
          <p className="hint">Лицензия клиники неактивна — новые приглашения недоступны.</p>
        ) : (
          <ClinicInvitePanel
            pending={pending.map((i) => ({
              id: i.id,
              email: i.email,
              token: i.token,
              expiresAt: i.expiresAt.toISOString(),
            }))}
          />
        )}
        {used.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <h4 className="chart-subtitle">Использованные</h4>
            <ul className="encounter-list">
              {used.map((i) => (
                <li key={i.id}>
                  <p className="encounter-field">
                    {i.email ?? "без email"} ·{" "}
                    {i.usedAt && new Date(i.usedAt).toLocaleDateString("ru-RU")}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function RetentionTile({
  label,
  figure,
  note,
  empty,
}: {
  label: string;
  figure: RetentionFigure;
  note: string;
  empty: string;
}) {
  const pct = figure.eligible > 0 ? Math.round((figure.retained / figure.eligible) * 100) : null;
  return (
    <div className="retention-tile">
      <span className="retention-tile__label">{label}</span>
      {pct === null ? (
        <>
          <strong className="retention-tile__value is-empty">нет данных</strong>
          <span className="retention-tile__note">{empty}</span>
        </>
      ) : (
        <>
          <strong className="retention-tile__value">{pct}%</strong>
          <span className="retention-tile__count">
            {figure.retained} из {figure.eligible}
          </span>
          <span className="retention-tile__note">{note}</span>
        </>
      )}
    </div>
  );
}
