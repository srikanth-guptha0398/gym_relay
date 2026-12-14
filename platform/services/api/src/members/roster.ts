import type { ImportPreview } from "@gymrelay/contracts";
import type { Queryable } from "../db.js";
import { parseRoster, type RosterRow } from "./csv.js";

export interface CheckedRow extends RosterRow {
  outcome: "ok" | "duplicate_in_file" | "already_member" | "invalid";
}

/**
 * Reads a roster and decides, row by row, what an import would do: add it, skip it as a repeat inside the file, skip it
 * because the gym already has that email or member number, or refuse it as invalid. Nothing is written.
 */
export async function checkRoster(q: Queryable, gymId: string, csv: string): Promise<{ columns: string[]; rows: CheckedRow[] }> {
  const { columns, rows } = parseRoster(csv);
  const emails = rows.map((r) => r.email).filter((e): e is string => e !== null);
  const numbers = rows.map((r) => r.memberNumber).filter((n): n is string => n !== null);
  const existing = await q.query<{ email: string | null; member_number: string | null }>(
    "select email, member_number from core.member_membership where gym_id = $1 and (email = any($2::text[]) or member_number = any($3::text[]))",
    [gymId, emails, numbers],
  );
  const takenEmails = new Set(existing.rows.map((r) => r.email).filter((e): e is string => e !== null));
  const takenNumbers = new Set(existing.rows.map((r) => r.member_number).filter((n): n is string => n !== null));

  // A row with neither an email nor a member number has nothing to match on. To stop the same file being imported twice
  // from adding these people again, it counts as a repeat when the gym already has the same name with the same phone.
  const identityKey = (name: string, phone: string | null): string => `${name.trim().toLowerCase()}|${phone ?? ""}`;
  const nameless = rows.filter((r) => r.email === null && r.memberNumber === null && r.problems.length === 0);
  const sameNames = await q.query<{ n: string; p: string }>(
    "select lower(btrim(full_name)) as n, coalesce(phone, '') as p from core.member_membership where gym_id = $1 and lower(btrim(full_name)) = any($2::text[])",
    [gymId, nameless.map((r) => r.fullName.trim().toLowerCase())],
  );
  const takenIdentities = new Set(sameNames.rows.map((r) => `${r.n}|${r.p}`));
  const seenIdentities = new Set<string>();

  const seenEmails = new Set<string>();
  const seenNumbers = new Set<string>();
  const checked = rows.map((row): CheckedRow => {
    if (row.problems.length > 0) return { ...row, outcome: "invalid" };
    const repeats = (row.email !== null && seenEmails.has(row.email)) || (row.memberNumber !== null && seenNumbers.has(row.memberNumber));
    if (row.email !== null) seenEmails.add(row.email);
    if (row.memberNumber !== null) seenNumbers.add(row.memberNumber);
    if (row.email === null && row.memberNumber === null) {
      const key = identityKey(row.fullName, row.phone);
      if (seenIdentities.has(key)) return { ...row, problems: ["Repeats a row earlier in this file (same name and phone)."], outcome: "duplicate_in_file" };
      seenIdentities.add(key);
      if (takenIdentities.has(key)) return { ...row, problems: ["This gym already has a member with the same name and phone."], outcome: "already_member" };
    }
    if (repeats) return { ...row, problems: ["Repeats an email or member number earlier in this file."], outcome: "duplicate_in_file" };
    if ((row.email !== null && takenEmails.has(row.email)) || (row.memberNumber !== null && takenNumbers.has(row.memberNumber))) {
      return { ...row, problems: ["This gym already has a member with that email or member number."], outcome: "already_member" };
    }
    return { ...row, outcome: "ok" };
  });
  return { columns, rows: checked };
}

export function toPreview(columns: string[], rows: CheckedRow[]): ImportPreview {
  const ok = rows.filter((r) => r.outcome === "ok").length;
  return {
    columns,
    rows: rows.map((r) => ({
      line: r.line,
      outcome: r.outcome,
      problems: r.problems,
      data: r.outcome === "invalid" ? null : { fullName: r.fullName, email: r.email, phone: r.phone, memberNumber: r.memberNumber, startDate: r.startDate, endDate: r.endDate },
    })),
    summary: { total: rows.length, ok, skipped: rows.length - ok },
  };
}

/**
 * The next free member numbers for a gym ("0001", "0002", ...), continuing after the highest all-digit number in use. Takes a
 * lock for the rest of the transaction so two people adding members at once cannot be given the same number.
 */
export async function nextMemberNumbers(q: Queryable, gymId: string, count: number, reserved: Set<string> = new Set()): Promise<string[]> {
  await q.query("select pg_advisory_xact_lock(hashtextextended($1::text || ':member-number', 0))", [gymId]);
  const result = await q.query<{ highest: string | null }>("select max(member_number::bigint)::text as highest from core.member_membership where gym_id = $1 and member_number ~ '^[0-9]{1,15}$'", [gymId]);
  let next = Number(result.rows[0]?.highest ?? "0");
  const out: string[] = [];
  while (out.length < count) {
    next += 1;
    const candidate = String(next).padStart(4, "0");
    if (!reserved.has(candidate)) out.push(candidate);
  }
  return out;
}
