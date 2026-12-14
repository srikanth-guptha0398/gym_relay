/** The state a form shows after submitting: nothing yet, a message, or problems with particular fields. */
export interface ActionState {
  error?: string;
  notice?: string;
  fieldErrors?: Record<string, string>;
  /** Set when the person should be offered a different next step (for example "sign in instead"). */
  next?: "sign-in" | "done-member";
}

export const idle: ActionState = {};

/** A trimmed text field from a form. */
export const field = (data: FormData, key: string): string => String(data.get(key) ?? "").trim();

/** A field exactly as typed (passwords keep their spaces). */
export const raw = (data: FormData, key: string): string => String(data.get(key) ?? "");

interface ApiFailure {
  status: number;
  code: string;
  message: string;
  details: Record<string, unknown> | undefined;
}

/** A failed API call as something a form can show, attaching the message to a field when the API named one. */
export function failure(result: ApiFailure): ActionState {
  const name = typeof result.details?.field === "string" ? result.details.field : null;
  const message = result.status === 429 ? "Too many attempts. Wait a minute and try again." : result.message;
  return name ? { error: message, fieldErrors: { [name]: message } } : { error: message };
}
