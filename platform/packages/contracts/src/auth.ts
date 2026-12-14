import { z } from "zod";

const email = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((value) => value.toLowerCase());

/** Long enough to resist guessing, with no composition rules (they push people to predictable patterns). */
export const NewPassword = z.string().min(10, "Use at least 10 characters.").max(200);

export const LoginRequest = z.object({ email, password: z.string().min(1).max(200) });
export type LoginRequest = z.infer<typeof LoginRequest>;

export const RefreshRequest = z.object({ refreshToken: z.string().min(10).max(2000) });
export type RefreshRequest = z.infer<typeof RefreshRequest>;

export const RecoverRequest = z.object({ email });
export type RecoverRequest = z.infer<typeof RecoverRequest>;

/** Completes a password reset with the token from the emailed link. */
export const ResetPasswordRequest = z.object({ accessToken: z.string().min(10).max(4000), newPassword: NewPassword });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export const Session = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  /** Seconds until the access token expires. */
  expiresIn: z.number().int().positive(),
  /** The same moment as epoch seconds, so a client can schedule its refresh without trusting its own clock arithmetic. */
  expiresAt: z.number().int().positive(),
});
export type Session = z.infer<typeof Session>;
