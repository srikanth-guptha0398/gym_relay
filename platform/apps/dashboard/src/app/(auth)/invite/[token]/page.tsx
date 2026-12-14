import { checkBrandColor, InvitationLookup } from "@gymrelay/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { SubmitButton } from "../../../../components/forms";
import { maybeMe, publicCall } from "../../../../lib/server";
import { acceptExistingAction, signOutAction } from "../../actions";
import { AcceptForm } from "./form";

export const metadata: Metadata = { title: "You are invited" };

const ROLE_WORDS: Record<string, string> = { owner: "an owner", admin: "an admin", trainer: "a trainer", reception: "front-desk staff" };

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ problem?: string; joined?: string }> }) {
  const { token } = await params;
  const { problem, joined } = await searchParams;
  const look = /^[A-Za-z0-9_-]{43}$/.test(token) ? await publicCall<InvitationLookup>(`/v1/invitations/lookup?token=${token}`, { schema: InvitationLookup }) : null;
  if (!look?.ok) {
    return (
      <div className="auth-card">
        <h1>This invitation link is not valid</h1>
        <p>Check that you opened the whole link from the email. If it still does not work, ask the gym to send a new invitation.</p>
        <Link href="/login">Go to sign in</Link>
      </div>
    );
  }
  const invite = look.data;
  const check = checkBrandColor(invite.primaryColor);
  const brand = { "--accent": invite.primaryColor, "--accent-ink": check?.labelColor ?? "#0B0F14" } as CSSProperties;
  const role = invite.kind === "staff" ? (ROLE_WORDS[invite.staffRole ?? ""] ?? "a team member") : "a member";
  const appLink = `gymrelay://invite?token=${token}`;

  const header = (
    <>
      <div className="gymmark">
        <i aria-hidden="true" />
        <strong>{invite.gymName}</strong>
      </div>
      <h1>You are invited</h1>
      <p>
        <strong>{invite.gymName}</strong> has invited <strong>{invite.email}</strong> to join as {role}.
      </p>
    </>
  );

  if (invite.status !== "pending" || joined) {
    const text = joined || invite.status === "accepted" ? "This invitation has already been accepted." : invite.status === "expired" ? "This invitation has expired. Ask the gym to send a new one." : "This invitation was cancelled. Ask the gym to send a new one.";
    return (
      <div className="auth-card" style={brand}>
        {header}
        <p className="msg" role="status">{text}</p>
        {invite.kind === "member" ? <a className="btn primary" href={appLink}>Open the GymRelay app</a> : <Link className="btn primary" href="/login">Sign in</Link>}
      </div>
    );
  }

  const me = await maybeMe();
  if (me) {
    const matches = me.user.email?.toLowerCase() === invite.email.toLowerCase();
    return (
      <div className="auth-card" style={brand}>
        {header}
        {problem ? <p className="msg bad" role="alert">{problem}</p> : null}
        {matches ? (
          <form action={acceptExistingAction.bind(null, token)} className="stack">
            <p>You are signed in as {me.user.email}.</p>
            <SubmitButton>Accept the invitation</SubmitButton>
          </form>
        ) : (
          <form action={signOutAction} className="stack">
            <p className="msg">You are signed in as {me.user.email}, but this invitation is for {invite.email}. Sign out, then open the link again.</p>
            <SubmitButton variant="plain">Sign out</SubmitButton>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="auth-card" style={brand}>
      {header}
      {problem ? <p className="msg bad" role="alert">{problem}</p> : null}
      <AcceptForm token={token} email={invite.email} kind={invite.kind} appLink={appLink} />
    </div>
  );
}
