import { AppError } from "./errors.js";

interface PgError {
  code?: unknown;
  constraint?: unknown;
}

// Friendly messages for the constraints a person can actually run into. Anything else gets a generic message.
const CONSTRAINT_MESSAGES: Record<string, string> = {
  member_membership_email_uq: "A member with this email already exists in this gym.",
  member_membership_number_uq: "That member number is already used in this gym.",
  invitation_pending_uq: "There is already a pending invitation for this address.",
  staff_membership_gym_id_user_id_key: "That person is already on the team.",
  attendance_one_per_day_uq: "That member is already checked in today.",
};

/**
 * Turns a database rule violation into a clean, safe answer. The database stays the last line of defence; this makes its
 * refusals readable and keeps raw errors, table names and values out of responses.
 */
export function mapDbError(error: unknown): AppError | null {
  const { code, constraint } = (error ?? {}) as PgError;
  if (typeof code !== "string") return null;
  const named = typeof constraint === "string" ? CONSTRAINT_MESSAGES[constraint] : undefined;
  switch (code) {
    case "23505":
      return new AppError("conflict", named ?? "That already exists.");
    case "23514":
    case "22P02":
    case "22007":
    case "22008":
      return new AppError("validation_failed", "One of the values is not allowed.");
    case "42501":
      return new AppError("forbidden", "You do not have permission to do that.");
    case "23503":
      return new AppError("not_found", "Something this refers to does not exist.");
    case "57014":
      return new AppError("unavailable", "That took too long. Try again.");
    default:
      return null;
  }
}
