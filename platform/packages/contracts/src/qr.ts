import { z } from "zod";

/** A code changes every this many seconds, and is accepted for the window before, at and after the moment it is checked. */
export const QR_WINDOW_SECONDS = 30;

/** What a member's phone needs to make codes by itself, offline. The key is this member's own; it cannot make anyone else's. */
export const QrKeyResponse = z.object({
  gymId: z.uuid(),
  memberId: z.uuid(),
  /** The random public id inside every code. Not a secret, and not derivable from anything. */
  publicId: z.uuid(),
  keyVersion: z.number().int().min(1),
  /** 32 bytes, base64. Keep it in the phone's secure storage. */
  key: z.string(),
  /** The server's clock, in whole seconds, so the phone can correct for its own clock being wrong. */
  serverTimeSeconds: z.number().int(),
  windowSeconds: z.literal(QR_WINDOW_SECONDS),
});
export type QrKeyResponse = z.infer<typeof QrKeyResponse>;

export const ScanRequest = z
  .object({
    /** The text read from the QR. Never stored or logged. */
    payload: z.string().min(1).max(200),
    /** Made by the scanning device for each scan, so a retry after a timeout is recognised and counted once. */
    eventId: z.uuid(),
  })
  .strict();
export type ScanRequest = z.infer<typeof ScanRequest>;

export const ManualCheckInRequest = z.object({ memberId: z.uuid(), eventId: z.uuid().optional() }).strict();
export type ManualCheckInRequest = z.infer<typeof ManualCheckInRequest>;

export const ScanMember = z.object({ id: z.uuid(), fullName: z.string(), memberNumber: z.string().nullable(), status: z.string() });

/** The answer a scanning screen shows: name and number to eyeball, and a clear result. */
export const ScanResult = z.object({
  outcome: z.enum(["credited", "already_credited", "rejected"]),
  reason: z.enum(["invalid_code", "not_active", "unknown_member"]).nullable(),
  replayed: z.boolean(),
  member: ScanMember.nullable(),
  /** The gym-local date the visit counts for. */
  date: z.string().nullable(),
});
export type ScanResult = z.infer<typeof ScanResult>;

export const AttendanceItem = z.object({
  id: z.uuid(),
  memberId: z.uuid(),
  fullName: z.string(),
  memberNumber: z.string().nullable(),
  date: z.string(),
  checkedInAt: z.string(),
  source: z.enum(["qr", "manual"]),
  voided: z.boolean(),
  voidReason: z.string().nullable(),
});
export const AttendanceList = z.object({ date: z.string(), items: z.array(AttendanceItem) });
export type AttendanceList = z.infer<typeof AttendanceList>;
export const AttendanceQuery = z.object({ date: z.iso.date().optional(), includeVoided: z.stringbool().default(false) });

export const VoidAttendanceRequest = z.object({ reason: z.string().trim().min(1).max(200) }).strict();

export const OwnAttendance = z.object({ gymId: z.uuid(), thisMonth: z.number().int(), recentDates: z.array(z.string()) });
export type OwnAttendance = z.infer<typeof OwnAttendance>;
