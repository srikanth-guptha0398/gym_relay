import { Overview } from "@gymrelay/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { apiOrThrow, can, requireStaff } from "../../lib/server";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const s = await requireStaff();
  const o = await apiOrThrow(`/v1/gyms/${s.gym.gymId}/overview`, Overview);
  const frontDesk = can.frontDesk(s.gym.role);
  const needsStart = frontDesk && o.members.total === 0;
  const needsInvites = frontDesk && o.members.total > 0 && o.members.withAccount === 0 && (o.pendingInvitations ?? 0) === 0;
  return (
    <>
      <h1>{s.gym.gymName}</h1>
      <p className="lead">Today, {o.date}</p>

      <div className="grid">
        <Link className="card stat" href="/attendance">
          <strong>{o.visitsToday}</strong>
          <span>Visits today</span>
        </Link>
        <Link className="card stat" href="/members?status=active">
          <strong>{o.members.active}</strong>
          <span>Active members{o.members.paused + o.members.expired > 0 ? ` (${o.members.paused + o.members.expired} paused or expired)` : ""}</span>
        </Link>
        <Link className="card stat" href="/members">
          <strong>{o.members.withAccount}</strong>
          <span>Using the app of {o.members.total}</span>
        </Link>
        {o.pendingInvitations !== null ? (
          <Link className="card stat" href="/settings#invitations">
            <strong>{o.pendingInvitations}</strong>
            <span>Invitations waiting</span>
          </Link>
        ) : null}
        <Link className="card stat" href="/settings#team">
          <strong>{o.staff}</strong>
          <span>On the team</span>
        </Link>
      </div>

      {needsStart || needsInvites ? (
        <section className="card" style={{ marginTop: 20 }} aria-labelledby="start">
          <h2 id="start" style={{ marginTop: 0 }}>Get started</h2>
          {needsStart ? (
            <ol>
              <li>
                <Link href="/members/import">Import your members</Link> from a spreadsheet, or <Link href="/members/new">add one</Link>.
              </li>
              <li>Invite them to the app so they can show their entry code.</li>
              <li>
                Open <Link href="/attendance">Attendance</Link> on the front-desk phone and scan their codes.
              </li>
            </ol>
          ) : (
            <p>
              Your members are added. <Link href="/members">Invite them to the app</Link> so they can show their entry code at the door.
            </p>
          )}
        </section>
      ) : null}
    </>
  );
}
