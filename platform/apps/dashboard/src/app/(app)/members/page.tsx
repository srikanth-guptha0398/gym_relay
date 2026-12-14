import { MemberList } from "@gymrelay/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { apiOrThrow, can, requireStaff } from "../../../lib/server";

export const metadata: Metadata = { title: "Members" };
export const dynamic = "force-dynamic";

const STATUS_TONE = { active: "ok", pending: "warn", paused: "warn", expired: "bad", archived: "" } as const;

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ query?: string; status?: string; cursor?: string }> }) {
  const s = await requireStaff();
  const { query = "", status = "", cursor = "" } = await searchParams;
  const qs = new URLSearchParams({ limit: "25" });
  if (query) qs.set("query", query);
  if (status) qs.set("status", status);
  if (cursor) qs.set("cursor", cursor);
  const list = await apiOrThrow(`/v1/gyms/${s.gym.gymId}/members?${qs.toString()}`, MemberList);
  const next = new URLSearchParams();
  if (query) next.set("query", query);
  if (status) next.set("status", status);
  if (list.nextCursor) next.set("cursor", list.nextCursor);

  return (
    <>
      <div className="row">
        <h1 style={{ flex: 1 }}>Members</h1>
        {can.frontDesk(s.gym.role) ? (
          <>
            <Link className="btn" href="/members/import">Import from a spreadsheet</Link>
            <Link className="btn primary" href="/members/new">Add member</Link>
          </>
        ) : null}
      </div>

      <form className="toolbar" role="search" action="/members">
        <div className="field" style={{ flex: "1 1 240px" }}>
          <label htmlFor="q">Search by name, email, number or phone</label>
          <input id="q" name="query" defaultValue={query} type="search" />
        </div>
        <div className="field">
          <label htmlFor="st">Status</label>
          <select id="st" name="status" defaultValue={status}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="expired">Expired</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <button className="btn" type="submit">Search</button>
      </form>

      {list.items.length === 0 ? (
        <p className="card">{query || status ? "No members match that search." : s.gym.role === "trainer" ? "No members are assigned to you yet." : "No members yet. Add one or import a spreadsheet."}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only" style={{ position: "absolute", left: -999 }}>Members</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Number</th>
                <th scope="col">Email</th>
                <th scope="col">Status</th>
                <th scope="col">App</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((m) => (
                <tr key={m.id}>
                  <td>
                    <Link href={`/members/${m.id}`}>{m.fullName}</Link>
                  </td>
                  <td>{m.memberNumber ?? "—"}</td>
                  <td>{m.email ?? "—"}</td>
                  <td>
                    <span className={`badge ${STATUS_TONE[m.status]}`}>{m.status}</span>
                  </td>
                  <td>{m.hasAccount ? <span className="badge ok">using the app</span> : m.invitation === "pending" ? <span className="badge warn">invited</span> : <span className="badge">not invited</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="row" style={{ marginTop: 14 }}>
        {cursor ? <Link className="btn small" href={`/members?${new URLSearchParams({ ...(query ? { query } : {}), ...(status ? { status } : {}) }).toString()}`}>First page</Link> : null}
        {list.nextCursor ? <Link className="btn small" href={`/members?${next.toString()}`}>Next page</Link> : null}
      </div>
    </>
  );
}
