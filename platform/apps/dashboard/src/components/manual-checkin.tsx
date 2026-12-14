"use client";

import type { ScanResult } from "@gymrelay/contracts";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { manualCheckInAction, searchMembersAction, type FoundMember } from "../app/(app)/attendance/actions";
import { ScanResultCard } from "./scan-result";

/** For members without a phone, a flat battery, or a camera that will not cooperate. */
export function ManualCheckIn() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundMember[] | null>(null);
  const [shown, setShown] = useState<{ result: ScanResult | null; error: string | null } | null>(null);
  const [pending, start] = useTransition();

  return (
    <section className="stack" aria-labelledby="manual-h">
      <h2 id="manual-h" style={{ margin: 0 }}>Check in by name</h2>
      <form
        className="toolbar"
        style={{ margin: 0 }}
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => setFound(await searchMembersAction(query)));
        }}
      >
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="mq">Name, number, email or phone</label>
          <input id="mq" value={query} onChange={(e) => setQuery(e.target.value)} type="search" autoComplete="off" />
        </div>
        <button className="btn" type="submit" disabled={pending || query.trim().length < 2}>Find</button>
      </form>
      {found && found.length === 0 ? <p>No member found.</p> : null}
      {found && found.length > 0 ? (
        <ul className="hits">
          {found.map((m) => (
            <li key={m.id}>
              <span>
                <strong>{m.fullName}</strong>
                <br />
                <small>{m.memberNumber ?? "no number"} · {m.status}</small>
              </span>
              <button
                className="btn small primary"
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const outcome = await manualCheckInAction(m.id);
                    setShown(outcome.ok ? { result: outcome.result, error: null } : { result: null, error: outcome.message });
                    if (outcome.ok && outcome.result.outcome !== "rejected") router.refresh();
                  })
                }
              >
                Check in
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {shown?.result ? <ScanResultCard result={shown.result} /> : null}
      {shown?.error ? <p className="msg bad" role="alert">{shown.error}</p> : null}
    </section>
  );
}
