import { Member } from "@gymrelay/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MemberForm } from "../../../../components/member-form";
import { SubmitButton } from "../../../../components/forms";
import { api, can, requireStaff } from "../../../../lib/server";
import { checkInAction, inviteMemberAction, rotateKeyAction, updateMemberAction } from "../actions";

export const metadata: Metadata = { title: "Member" };
export const dynamic = "force-dynamic";

export default async function MemberPage({ params, searchParams }: { params: Promise<{ memberId: string }>; searchParams: Promise<{ notice?: string; problem?: string }> }) {
  const { memberId } = await params;
  const { notice, problem } = await searchParams;
  const s = await requireStaff();
  const result = await api<Member>(`/v1/gyms/${s.gym.gymId}/members/${memberId}`, { schema: Member });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) notFound();
    throw new Error(result.message);
  }
  const m = result.data;
  const frontDesk = can.frontDesk(s.gym.role);

  return (
    <>
      <p><Link href="/members">← Members</Link></p>
      <h1>{m.fullName}</h1>
      <p className="lead">
        {m.memberNumber ? `Member ${m.memberNumber} · ` : ""}
        {m.hasAccount ? "Using the app" : m.invitation === "pending" ? "Invited to the app" : "Not on the app yet"}
      </p>
      {notice ? <p className="msg ok" role="status">{notice}</p> : null}
      {problem ? <p className="msg bad" role="alert">{problem}</p> : null}

      {frontDesk ? (
        <>
          <section className="card" aria-labelledby="details">
            <h2 id="details" style={{ marginTop: 0 }}>Details</h2>
            <MemberForm
              action={updateMemberAction.bind(null, m.id)}
              editing
              emailLocked={m.hasAccount}
              values={{ fullName: m.fullName, email: m.email ?? "", phone: m.phone ?? "", memberNumber: m.memberNumber ?? "", startDate: m.startDate ?? "", endDate: m.endDate ?? "", status: m.status }}
            />
          </section>

          <section className="card" aria-labelledby="actions">
            <h2 id="actions" style={{ marginTop: 0 }}>Actions</h2>
            <div className="row">
              <form action={checkInAction.bind(null, m.id)}>
                <SubmitButton pendingText="Checking in…">Check in today</SubmitButton>
              </form>
              {!m.hasAccount ? (
                <form action={inviteMemberAction.bind(null, m.id)}>
                  <SubmitButton variant="plain" pendingText="Sending…">{m.invitation === "pending" ? "Send the invitation again" : "Invite to the app"}</SubmitButton>
                </form>
              ) : null}
              {m.hasAccount ? (
                <form action={rotateKeyAction.bind(null, m.id)}>
                  <SubmitButton variant="danger" pendingText="Resetting…">Reset entry code</SubmitButton>
                </form>
              ) : null}
            </div>
            {!m.hasAccount && !m.email ? <p style={{ marginTop: 12 }}>Add an email address above to invite this member to the app.</p> : null}
            {m.hasAccount ? <p style={{ marginTop: 12 }}>Reset the entry code if a phone is lost: the old code stops working at once, and the app fetches a new one.</p> : null}
          </section>
        </>
      ) : (
        <section className="card">
          <p>Status: {m.status}</p>
          <p>Email: {m.email ?? "—"}</p>
          <p>Phone: {m.phone ?? "—"}</p>
        </section>
      )}
    </>
  );
}
