"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "../../../../components/forms";
import { idle } from "../../../../lib/form";
import { acceptInviteAction } from "../../actions";

export function AcceptForm({ token, email, kind, appLink }: { token: string; email: string; kind: "staff" | "member"; appLink: string }) {
  const [state, action] = useActionState(acceptInviteAction.bind(null, token), idle);

  if (state.next === "done-member") {
    return (
      <div className="stack">
        <p className="msg ok" role="status">Your account is ready. Open the GymRelay app on your phone and sign in with {email}.</p>
        <a className="btn primary" href={appLink}>Open the GymRelay app</a>
      </div>
    );
  }
  return (
    <form action={action} className="stack" noValidate>
      <Field label="Your name" name="displayName" autoComplete="name" required autoFocus />
      <Field label="Choose a password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters." error={state.fieldErrors?.password} />
      <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" required error={state.fieldErrors?.confirm} />
      <FormMessage state={state} />
      {state.next === "sign-in" ? <Link className="btn primary" href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>Sign in to accept</Link> : null}
      <SubmitButton pendingText="Creating your account…">{kind === "staff" ? "Create my account" : "Join the gym"}</SubmitButton>
    </form>
  );
}
