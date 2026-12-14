"use client";

import { useActionState, useEffect, useState } from "react";
import { Field, FormMessage, SubmitButton } from "../../../components/forms";
import { idle } from "../../../lib/form";
import { resetPasswordAction } from "../actions";

/**
 * The reset link brings the recovery token in the part of the address after "#", which the browser never sends to any
 * server. It is read here, used once, and removed from the address bar.
 */
export function ResetForm() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    setToken(params.get("access_token"));
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  if (token === undefined) return <p>Checking your link…</p>;
  if (!token) return <p className="msg bad" role="alert">This link is not valid or has expired. Ask for a new reset link.</p>;
  return <PasswordForm token={token} />;
}

function PasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction.bind(null, token), idle);
  return (
    <form action={action} className="stack" noValidate>
      <Field label="New password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters." error={state.fieldErrors?.password} />
      <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" required error={state.fieldErrors?.confirm} />
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…">Change password</SubmitButton>
    </form>
  );
}
