"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "../../../components/forms";
import { idle } from "../../../lib/form";
import { recoverAction } from "../actions";

export function ForgotForm() {
  const [state, action] = useActionState(recoverAction, idle);
  return (
    <form action={action} className="stack" noValidate>
      <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
      <FormMessage state={state} />
      <SubmitButton pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}
