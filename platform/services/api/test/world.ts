import { createHash, randomUUID } from "node:crypto";
import pg from "pg";

/** A small fictional world used by the database tests: two gyms, overlapping roles, two trainers, reception, members. */
export interface World {
  gymA: string;
  gymB: string;
  users: Record<"ownerA" | "adminA" | "trainerA1" | "trainerA2" | "receptionA" | "memberA1" | "ownerB" | "both" | "stranger", string>;
  staff: Record<"ownerA" | "adminA" | "trainerA1" | "trainerA2" | "receptionA" | "ownerB" | "bothInB", string>;
  members: Record<"A1" | "A2" | "A3" | "B1", string>;
}

export const sha256 = (text: string): Buffer => createHash("sha256").update(text).digest();

export async function resetTenantTables(owner: pg.Client): Promise<void> {
  await owner.query("truncate core.audit_event, core.scan_event, core.attendance, core.invitation, core.trainer_assignment, core.member_membership, core.staff_membership, core.gym_theme, core.gym, core.user_profile restart identity cascade");
}

/** Builds the world as the database owner (bypassing policies), the way the platform operator's script would. */
export async function buildWorld(owner: pg.Client): Promise<World> {
  await resetTenantTables(owner);
  const id = () => randomUUID();
  const users = {
    ownerA: id(), adminA: id(), trainerA1: id(), trainerA2: id(), receptionA: id(), memberA1: id(), ownerB: id(), both: id(), stranger: id(),
  };
  const gymA = id();
  const gymB = id();
  for (const [key, userId] of Object.entries(users)) {
    await owner.query("insert into core.user_profile (user_id, display_name) values ($1, $2)", [userId, key]);
  }
  await owner.query("insert into core.gym (id, name) values ($1, 'Iron Works'), ($2, 'Peak Fitness')", [gymA, gymB]);
  await owner.query("insert into core.gym_theme (gym_id, primary_color) values ($1, '#4FD1C5'), ($2, '#FFB020')", [gymA, gymB]);

  const staff = { ownerA: id(), adminA: id(), trainerA1: id(), trainerA2: id(), receptionA: id(), ownerB: id(), bothInB: id() };
  const staffRows: [string, string, string, string][] = [
    [staff.ownerA, gymA, users.ownerA, "owner"],
    [staff.adminA, gymA, users.adminA, "admin"],
    [staff.trainerA1, gymA, users.trainerA1, "trainer"],
    [staff.trainerA2, gymA, users.trainerA2, "trainer"],
    [staff.receptionA, gymA, users.receptionA, "reception"],
    [staff.ownerB, gymB, users.ownerB, "owner"],
    [staff.bothInB, gymB, users.both, "admin"],
  ];
  for (const [rowId, gym, userId, role] of staffRows) {
    await owner.query("insert into core.staff_membership (id, gym_id, user_id, role) values ($1,$2,$3,$4)", [rowId, gym, userId, role]);
  }

  const members = { A1: id(), A2: id(), A3: id(), B1: id() };
  const memberRows: [string, string, string | null, string, string][] = [
    [members.A1, gymA, users.memberA1, "Asha Member", "asha@example.test"],
    [members.A2, gymA, null, "Walk-in Wendy", "wendy@example.test"],
    [members.A3, gymA, users.both, "Both Person", "both@example.test"],
    [members.B1, gymB, null, "Bela Member", "bela@example.test"],
  ];
  for (const [rowId, gym, userId, name, email] of memberRows) {
    await owner.query("insert into core.member_membership (id, gym_id, user_id, full_name, email, status) values ($1,$2,$3,$4,$5,'active')", [rowId, gym, userId, name, email]);
  }
  await owner.query("insert into core.trainer_assignment (gym_id, member_id, staff_id) values ($1,$2,$3)", [gymA, members.A1, staff.trainerA1]);
  return { gymA, gymB, users, staff, members };
}
