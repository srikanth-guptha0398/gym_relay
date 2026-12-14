import { Gym, InvitationList, StaffList } from "@gymrelay/contracts";
import type { Metadata } from "next";
import { SubmitButton } from "../../../components/forms";
import { GymForm, InviteStaffForm, ThemeForm } from "../../../components/settings-forms";
import { api, apiOrThrow, can, requireStaff } from "../../../lib/server";
import { resendInvitationAction, revokeInvitationAction, updateStaffAction } from "./actions";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

const ROLE_LABEL = { owner: "Owner", admin: "Admin", trainer: "Trainer", reception: "Reception" } as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ notice?: string; problem?: string }> }) {
  const s = await requireStaff();
  const { notice, problem } = await searchParams;
  const manage = can.manageGym(s.gym.role);
  const gym = await apiOrThrow(`/v1/gyms/${s.gym.gymId}`, Gym);
  const staff = await apiOrThrow(`/v1/gyms/${s.gym.gymId}/staff`, StaffList);
  const invitations = manage ? await api(`/v1/gyms/${s.gym.gymId}/invitations?status=pending`, { schema: InvitationList }) : null;
  const zones = Intl.supportedValuesOf("timeZone");
  const isOwner = s.gym.role === "owner";
  const activeOwners = staff.items.filter((m) => m.role === "owner" && m.status === "active").length;

  return (
    <>
      <h1>Settings</h1>
      {notice ? <p className="msg ok" role="status">{notice}</p> : null}
      {problem ? <p className="msg bad" role="alert">{problem}</p> : null}

      <section className="card" aria-labelledby="gym">
        <h2 id="gym" style={{ marginTop: 0 }}>Your gym</h2>
        {manage ? <GymForm name={gym.name} timezone={gym.timezone} zones={zones} /> : (
          <p>
            {gym.name} · time zone {gym.timezone}. Only an owner or admin can change these.
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="brand">
        <h2 id="brand" style={{ marginTop: 0 }}>Brand colour</h2>
        <p>Members see your gym in this colour in the app. Colours that would hide text are refused.</p>
        {manage ? <ThemeForm color={gym.primaryColor} /> : <p>Current colour: {gym.primaryColor}.</p>}
      </section>

      <section className="card" id="team" aria-labelledby="team-h">
        <h2 id="team-h" style={{ marginTop: 0 }}>Team</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                {manage ? <th scope="col">Change</th> : null}
              </tr>
            </thead>
            <tbody>
              {staff.items.map((m) => {
                const mine = m.userId === s.user.id;
                const protectedOwner = m.role === "owner" && !isOwner;
                const lastOwner = m.role === "owner" && activeOwners <= 1;
                return (
                  <tr key={m.staffId} style={m.status === "removed" ? { opacity: 0.55 } : undefined}>
                    <td>
                      {m.displayName}
                      {mine ? " (you)" : ""}
                      {m.status === "removed" ? <span className="badge" style={{ marginLeft: 8 }}>removed</span> : null}
                    </td>
                    <td>{ROLE_LABEL[m.role]}</td>
                    {manage ? (
                      <td>
                        {m.status === "removed" || protectedOwner ? (
                          "—"
                        ) : (
                          <div className="row">
                            <form action={updateStaffAction.bind(null, m.staffId)} className="row">
                              <select name="role" defaultValue={m.role} aria-label={`Role for ${m.displayName}`} style={{ minHeight: 34, padding: "2px 8px", width: "auto" }}>
                                <option value="trainer">Trainer</option>
                                <option value="reception">Reception</option>
                                <option value="admin">Admin</option>
                                {isOwner ? <option value="owner">Owner</option> : null}
                              </select>
                              <SubmitButton variant="plain" pendingText="…">Change</SubmitButton>
                            </form>
                            {!lastOwner ? (
                              <form action={updateStaffAction.bind(null, m.staffId)}>
                                <input type="hidden" name="remove" value="1" />
                                <SubmitButton variant="danger" pendingText="…">Remove</SubmitButton>
                              </form>
                            ) : null}
                          </div>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {manage ? (
          <>
            <h3 style={{ marginBottom: 8 }}>Invite someone to the team</h3>
            <InviteStaffForm canInviteOwner={isOwner} />
          </>
        ) : null}
      </section>

      {manage ? (
        <section className="card" id="invitations" aria-labelledby="inv-h">
          <h2 id="inv-h" style={{ marginTop: 0 }}>Invitations waiting</h2>
          {invitations && invitations.ok && invitations.data.items.length > 0 ? (
            <ul className="hits">
              {invitations.data.items.map((i) => (
                <li key={i.id}>
                  <span>
                    <strong>{i.email}</strong>
                    <br />
                    <small>
                      {i.kind === "staff" ? `Team · ${i.staffRole}` : "Member"} · {i.sendCount === 0 ? "not sent yet" : `sent ${i.sendCount}×`} · expires {i.expiresAt.slice(0, 10)}
                    </small>
                  </span>
                  <span className="row">
                    <form action={resendInvitationAction.bind(null, i.id)}>
                      <SubmitButton variant="plain" pendingText="Sending…">Send again</SubmitButton>
                    </form>
                    <form action={revokeInvitationAction.bind(null, i.id)}>
                      <SubmitButton variant="danger" pendingText="…">Cancel</SubmitButton>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No invitations are waiting.</p>
          )}
        </section>
      ) : null}
    </>
  );
}
