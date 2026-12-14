import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ImportTool } from "../../../../components/import-tool";
import { can, requireStaff } from "../../../../lib/server";

export const metadata: Metadata = { title: "Import members" };

export default async function ImportPage() {
  const s = await requireStaff();
  if (!can.frontDesk(s.gym.role)) redirect("/members");
  return (
    <>
      <p><Link href="/members">← Members</Link></p>
      <h1>Import members</h1>
      <p className="lead">
        Export your member list from your spreadsheet as CSV and choose it here. You see exactly what will happen before anything is saved. A column for the name is
        required; email, phone, member number, start date and end date are used when present (dates as YYYY-MM-DD or DD/MM/YYYY).
      </p>
      <ImportTool />
    </>
  );
}
