import { MAX_IMPORT_ROWS } from "@gymrelay/contracts";
import { parse } from "csv-parse/sync";
import { AppError } from "../errors.js";

export interface RosterRow {
  line: number;
  fullName: string;
  email: string | null;
  phone: string | null;
  memberNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  problems: string[];
}

export interface ParsedRoster {
  columns: string[];
  rows: RosterRow[];
}

type Field = "name" | "email" | "phone" | "number" | "start" | "end";

// Header names a gym's spreadsheet might use. Compared after lower-casing and removing everything but letters and digits.
const HEADERS: Record<Field, string[]> = {
  name: ["name", "fullname", "member", "membername", "customer"],
  email: ["email", "emailaddress", "mail"],
  phone: ["phone", "mobile", "phonenumber", "mobilenumber", "contact", "contactnumber"],
  number: ["membernumber", "memberno", "memberid", "membershipnumber", "membershipno", "id", "number"],
  start: ["start", "startdate", "joined", "joindate", "joiningdate", "membershipstart"],
  end: ["end", "enddate", "expiry", "expirydate", "expires", "validuntil", "membershipend"],
};

const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function detectDelimiter(firstLine: string): string {
  const counts: [string, number][] = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0] && counts[0][1] > 0 ? counts[0][0] : ",";
}

/** Reads YYYY-MM-DD or DD/MM/YYYY (also - and . as separators). Returns null when it is not a real calendar date. */
export function parseRosterDate(text: string): string | null {
  const trimmed = text.trim();
  let y: number;
  let m: number;
  let d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Reads a roster spreadsheet exported as CSV. Understands common header names, the comma, semicolon or tab delimiter,
 * a leading byte-order mark and quoted fields. Problems with a single row are reported on that row; a file that cannot be
 * read at all, or has no name column, is refused as a whole.
 */
export function parseRoster(csv: string): ParsedRoster {
  const firstLine = csv.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  let records: { record: string[]; info: { lines: number } }[];
  try {
    records = parse(csv, { delimiter: detectDelimiter(firstLine), bom: true, skip_empty_lines: true, relax_column_count: true, trim: true, info: true }) as unknown as { record: string[]; info: { lines: number } }[];
  } catch {
    throw new AppError("validation_failed", "That file could not be read as a CSV. Check quotes and separators.");
  }
  const header = records[0];
  if (!header) throw new AppError("validation_failed", "The file is empty.");
  const index = new Map<Field, number>();
  const columns: string[] = [];
  header.record.forEach((cell, position) => {
    const key = squash(cell);
    for (const field of Object.keys(HEADERS) as Field[]) {
      if (!index.has(field) && HEADERS[field].includes(key)) {
        index.set(field, position);
        columns.push(`${cell} → ${field === "name" ? "full name" : field === "number" ? "member number" : field === "start" ? "start date" : field === "end" ? "end date" : field}`);
      }
    }
  });
  if (!index.has("name")) throw new AppError("validation_failed", "The file needs a column for the member's name (for example \"Name\" or \"Full name\").");
  const body = records.slice(1);
  if (body.length === 0) throw new AppError("validation_failed", "The file has a header but no members.");
  if (body.length > MAX_IMPORT_ROWS) throw new AppError("validation_failed", `That file has more than ${MAX_IMPORT_ROWS} rows. Split it and import in parts.`);

  const cell = (record: string[], field: Field): string => (index.has(field) ? (record[index.get(field) as number] ?? "").trim() : "");
  const rows = body.map(({ record, info }): RosterRow => {
    const problems: string[] = [];
    const fullName = cell(record, "name");
    if (fullName.length === 0) problems.push("Name is missing.");
    if (fullName.length > 80) problems.push("Name is longer than 80 characters.");
    const emailRaw = cell(record, "email").toLowerCase();
    if (emailRaw.length > 0 && (!EMAIL.test(emailRaw) || emailRaw.length > 254)) problems.push("Email is not valid.");
    const phone = cell(record, "phone");
    if (phone.length > 30) problems.push("Phone is longer than 30 characters.");
    const number = cell(record, "number");
    if (number.length > 20) problems.push("Member number is longer than 20 characters.");
    const startRaw = cell(record, "start");
    const endRaw = cell(record, "end");
    const start = startRaw ? parseRosterDate(startRaw) : null;
    const end = endRaw ? parseRosterDate(endRaw) : null;
    if (startRaw && !start) problems.push("Start date is not understood (use YYYY-MM-DD or DD/MM/YYYY).");
    if (endRaw && !end) problems.push("End date is not understood (use YYYY-MM-DD or DD/MM/YYYY).");
    if (start && end && end < start) problems.push("End date is before the start date.");
    return {
      line: info.lines,
      fullName,
      email: emailRaw.length > 0 && EMAIL.test(emailRaw) ? emailRaw : null,
      phone: phone.length > 0 ? phone : null,
      memberNumber: number.length > 0 ? number : null,
      startDate: start,
      endDate: end,
      problems,
    };
  });
  return { columns, rows };
}
