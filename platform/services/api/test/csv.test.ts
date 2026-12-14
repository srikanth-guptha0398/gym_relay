import { describe, expect, it } from "vitest";
import { parseRoster, parseRosterDate } from "../src/members/csv.js";

describe("roster dates", () => {
  const cases: [string, string | null][] = [
    ["2026-11-16", "2026-11-16"],
    ["16/11/2026", "2026-11-16"],
    ["5/3/2026", "2026-03-05"],
    ["12-11-2026", "2026-11-12"],
    ["01.02.2026", "2026-02-01"],
    ["29/02/2024", "2024-02-29"], // a real leap day
    ["29/02/2025", null],
    ["31/04/2026", null],
    ["2026-13-01", null],
    ["2026-02-30", null],
    ["03/05/26", null],
    ["11/16/2026", null], // month-first dates are refused, not guessed
    ["tomorrow", null],
    ["", null],
  ];
  for (const [input, expected] of cases) it(`${JSON.stringify(input)} -> ${expected}`, () => expect(parseRosterDate(input)).toBe(expected));
});

describe("roster parsing", () => {
  it("reads a standard file and numbers lines as a spreadsheet would", () => {
    const { rows, columns } = parseRoster("Name,Email,Phone,Member Number,Start Date,End Date\nAsha Rao,ASHA@Example.test, 98765 ,M-1,01/02/2026,2026-12-31\n");
    expect(rows).toEqual([{ line: 2, fullName: "Asha Rao", email: "asha@example.test", phone: "98765", memberNumber: "M-1", startDate: "2026-02-01", endDate: "2026-12-31", problems: [] }]);
    expect(columns).toHaveLength(6);
  });

  it("understands other header names, extra columns and any order", () => {
    const { rows } = parseRoster("Branch,Mobile,Joined,Full Name,E-mail,Expiry\nPune,555,03/01/2026,Ben Joseph,ben@example.test,04/01/2027\n");
    expect(rows[0]).toMatchObject({ fullName: "Ben Joseph", email: "ben@example.test", phone: "555", startDate: "2026-01-03", endDate: "2027-01-04", problems: [] });
  });

  it("detects semicolon and tab delimiters and strips a byte-order mark", () => {
    expect(parseRoster("﻿Name;Email\nAnu;anu@example.test\n").rows[0]).toMatchObject({ fullName: "Anu", email: "anu@example.test" });
    expect(parseRoster("Name\tEmail\nTej\ttej@example.test\n").rows[0]).toMatchObject({ fullName: "Tej", email: "tej@example.test" });
  });

  it("keeps commas inside quoted names", () => {
    expect(parseRoster('Name,Email\n"Rao, Asha",a@example.test\n').rows[0]?.fullName).toBe("Rao, Asha");
  });

  it("skips blank lines, tolerates short rows, and keeps true line numbers", () => {
    const { rows } = parseRoster("Name,Email,Phone\n\nAsha,a@example.test\n\nBen\n");
    expect(rows.map((r) => [r.line, r.fullName, r.email])).toEqual([[3, "Asha", "a@example.test"], [5, "Ben", null]]);
  });

  it("reports each problem on its own row and keeps reading", () => {
    const { rows } = parseRoster(["Name,Email,Start,End,Phone", ",x@example.test,,,", `${"n".repeat(81)},,,,`, "Bad Mail,not-an-email,,,", "Bad Date,,31/04/2026,,", "Backwards,,01/06/2026,01/05/2026,", `Long Phone,,,,${"9".repeat(31)}`, "Fine,fine@example.test,,,"].join("\n"));
    expect(rows.map((r) => r.problems.length > 0)).toEqual([true, true, true, true, true, true, false]);
    expect(rows[0]?.problems).toContain("Name is missing.");
    expect(rows[1]?.problems).toContain("Name is longer than 80 characters.");
    expect(rows[2]?.problems).toContain("Email is not valid.");
    expect(rows[3]?.problems[0]).toContain("Start date is not understood");
    expect(rows[4]?.problems).toContain("End date is before the start date.");
    expect(rows[5]?.problems).toContain("Phone is longer than 30 characters.");
  });

  it("refuses a file as a whole when it cannot be used", () => {
    const refuse = (csv: string, message: RegExp) => expect(() => parseRoster(csv)).toThrow(message);
    refuse("", /empty/i);
    refuse("   \n\n", /empty/i);
    refuse("Email,Phone\nx@example.test,1\n", /name/i);
    refuse("Name,Email\n", /no members/i);
    refuse('Name,Email\n"unclosed,a@example.test\n', /could not be read/i);
  });

  it("refuses files over the row limit", () => {
    const big = "Name\n" + Array.from({ length: 2001 }, (_, i) => `Member ${i}`).join("\n");
    expect(() => parseRoster(big)).toThrow(/more than 2000/);
    expect(parseRoster("Name\n" + Array.from({ length: 2000 }, (_, i) => `Member ${i}`).join("\n")).rows).toHaveLength(2000);
  });
});
