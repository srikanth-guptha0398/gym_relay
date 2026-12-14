import type { Mail } from "./mailer.js";

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const ROLE_WORDS: Record<string, string> = { owner: "an owner", admin: "an admin", trainer: "a trainer", reception: "front-desk staff" };

export interface InvitationEmailInput {
  to: string;
  gymName: string;
  kind: "staff" | "member";
  staffRole: string | null;
  link: string;
  expiresAt: Date;
  primaryColor: string;
}

/** The email a person receives with their invitation link. Plain, no tracking, nothing but the gym and the link. */
export function invitationEmail(input: InvitationEmailInput): Mail {
  const asRole = input.kind === "staff" ? ROLE_WORDS[input.staffRole ?? ""] ?? "a team member" : "a member";
  const expires = input.expiresAt.toISOString().slice(0, 10);
  const subject = `${input.gymName} has invited you to GymRelay`;
  const text = [
    `${input.gymName} has invited you to join as ${asRole}.`,
    "",
    "Open this link to set up your account:",
    input.link,
    "",
    `The link works once and expires on ${expires}.`,
    "If you were not expecting this, you can ignore this email.",
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#111;line-height:1.5">
<p><strong>${escapeHtml(input.gymName)}</strong> has invited you to join as ${escapeHtml(asRole)}.</p>
<p><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:${escapeHtml(input.primaryColor)};color:#0b0f14;text-decoration:none;font-weight:600">Set up your account</a></p>
<p>Or copy this link into your browser:<br><span style="word-break:break-all">${escapeHtml(input.link)}</span></p>
<p style="color:#555">The link works once and expires on ${expires}. If you were not expecting this, you can ignore this email.</p>
</body></html>`;
  return { to: input.to, subject, text, html };
}
