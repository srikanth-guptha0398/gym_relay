import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { emptyMember, MemberForm } from "../../../../components/member-form";
import { can, requireStaff } from "../../../../lib/server";
import { createMemberAction } from "../actions";

export const metadata: Metadata = { title: "Add member" };

export default async function NewMemberPage() {
  const s = await requireStaff();
  if (!can.frontDesk(s.gym.role)) redirect("/members");
  return (
    <>
      <p><Link href="/members">← Members</Link></p>
      <h1>Add member</h1>
      <div className="card">
        <MemberForm action={createMemberAction} values={emptyMember} editing={false} />
      </div>
    </>
  );
}
