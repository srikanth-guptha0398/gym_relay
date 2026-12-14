"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "../lib/form";

export function SubmitButton({ children, pendingText = "Working…", variant = "primary" }: { children: ReactNode; pendingText?: string; variant?: "primary" | "plain" | "danger" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn ${variant}`} disabled={pending} aria-disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}

/** A form's outcome. Errors are announced to screen readers; notices are polite. */
export function FormMessage({ state }: { state: ActionState }) {
  if (state.error) return <p role="alert" className="msg bad">{state.error}</p>;
  if (state.notice) return <p role="status" className="msg ok">{state.notice}</p>;
  return null;
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "name"> {
  label: string;
  name: string;
  hint?: string;
  error?: string | undefined;
}

export function Field({ label, name, hint, error, id, ...input }: FieldProps) {
  const fieldId = id ?? `f-${name}`;
  return (
    <div className="field">
      <label htmlFor={fieldId}>{label}</label>
      <input id={fieldId} name={name} aria-invalid={error ? true : undefined} aria-describedby={error ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined} {...input} />
      {hint && !error ? <small id={`${fieldId}-hint`}>{hint}</small> : null}
      {error ? <small id={`${fieldId}-err`} className="bad">{error}</small> : null}
    </div>
  );
}
