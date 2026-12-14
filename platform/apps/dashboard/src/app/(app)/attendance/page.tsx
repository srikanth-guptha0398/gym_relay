import { AttendanceList } from "@gymrelay/contracts";
import type { Metadata } from "next";
import { SubmitButton } from "../../../components/forms";
import { ManualCheckIn } from "../../../components/manual-checkin";
import { Scanner } from "../../../components/scanner";
import { apiOrThrow, can, requireStaff } from "../../../lib/server";
import { voidVisitAction } from "./actions";

export const metadata: Metadata = { title: "Attendance" };
export const dynamic = "force-dynamic";

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ notice?: string; problem?: string }> }) {
  const s = await requireStaff();
  const { notice, problem } = await searchParams;
  const list = await apiOrThrow(`/v1/gyms/${s.gym.gymId}/attendance`, AttendanceList);
  const canVoid = can.voidVisits(s.gym.role);
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  return (
    <>
      <h1>Attendance</h1>
      <p className="lead">Members open their code in the GymRelay app and you scan it with this phone or computer.</p>
      {notice ? <p className="msg ok" role="status">{notice}</p> : null}
      {problem ? <p className="msg bad" role="alert">{problem}</p> : null}

      <div className="stack">
        <div className="card">
          <Scanner />
        </div>
        <div className="card">
          <ManualCheckIn />
        </div>

        <section className="card" aria-labelledby="today">
          <h2 id="today" style={{ marginTop: 0 }}>
            Today, {list.date}: {list.items.length} {list.items.length === 1 ? "visit" : "visits"}
          </h2>
          {list.items.length === 0 ? (
            <p>No one has checked in yet today.</p>
          ) : (
            <ul className="hits">
              {list.items.map((v) => (
                <li key={v.id}>
                  <span>
                    <strong>{v.fullName}</strong>
                    <br />
                    <small>
                      {v.memberNumber ?? "no number"} · {time(v.checkedInAt)} · {v.source === "qr" ? "scanned" : "checked in by hand"}
                    </small>
                  </span>
                  {canVoid ? (
                    <details>
                      <summary className="btn small">Cancel</summary>
                      <form action={voidVisitAction.bind(null, v.id)} className="row" style={{ marginTop: 8 }}>
                        <input name="reason" placeholder="Why? (for example scanned by mistake)" required maxLength={200} aria-label="Reason for cancelling" />
                        <SubmitButton variant="danger" pendingText="Cancelling…">
                          Cancel visit
                        </SubmitButton>
                      </form>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
