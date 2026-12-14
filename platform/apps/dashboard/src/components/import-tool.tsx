"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { ImportPreview, ImportResult } from "@gymrelay/contracts";
import { previewImportAction, runImportAction } from "../app/(app)/members/actions";

const OUTCOME_LABEL = { ok: "Will be added", duplicate_in_file: "Repeat in this file", already_member: "Already a member", invalid: "Cannot be read" } as const;
const OUTCOME_TONE = { ok: "ok", duplicate_in_file: "warn", already_member: "warn", invalid: "bad" } as const;

export function ImportTool() {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);
  const [pending, start] = useTransition();

  const reset = () => {
    setPreview(null);
    setResult(null);
    setMessage(null);
  };

  const check = () =>
    start(async () => {
      reset();
      const outcome = await previewImportAction(csv);
      if (outcome.ok) setPreview(outcome.preview);
      else setMessage(outcome.message);
    });

  const run = () =>
    start(async () => {
      const outcome = await runImportAction(csv, invite);
      if (outcome.ok) {
        setResult(outcome.result);
        setPreview(null);
      } else setMessage(outcome.message);
    });

  if (result) {
    return (
      <section className="card" role="status">
        <h2 style={{ marginTop: 0 }}>Done</h2>
        <p>
          <strong>{result.created}</strong> members added{result.skipped > 0 ? `, ${result.skipped} rows skipped` : ""}.
        </p>
        {invite ? (
          <p>
            {result.invited} invitations sent
            {result.invitationEmailsFailed > 0 ? `, ${result.invitationEmailsFailed} could not be sent (use “Send the invitation again” on the member)` : ""}
            {result.notInvited > 0 ? `, ${result.notInvited} not invited yet (the limit is 100 per import; invite the rest from their pages)` : ""}.
          </p>
        ) : null}
        <Link className="btn primary" href="/members">See the members</Link>
      </section>
    );
  }

  const importable = preview?.summary.ok ?? 0;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="field">
          <label htmlFor="file">CSV file</label>
          <input
            id="file"
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              reset();
              if (!file) return;
              if (file.size > 1_000_000) {
                setMessage("That file is larger than 1 MB. Split it and import in parts.");
                return;
              }
              setFileName(file.name);
              setCsv(await file.text());
            }}
          />
          <small>{fileName ? `${fileName} loaded.` : "Or paste the rows below."}</small>
        </div>
        <div className="field">
          <label htmlFor="paste">Or paste CSV text</label>
          <textarea id="paste" value={csv} onChange={(e) => { reset(); setCsv(e.target.value); }} placeholder={"Name,Email,Phone\nAsha Rao,asha@example.com,98765 43210"} />
        </div>
        <div className="row">
          <button className="btn primary" type="button" onClick={check} disabled={pending || csv.trim().length === 0}>
            {pending && !preview ? "Checking…" : "Check the file"}
          </button>
        </div>
        {message ? <p className="msg bad" role="alert">{message}</p> : null}
      </div>

      {preview ? (
        <div className="card stack" aria-live="polite">
          <h2 style={{ margin: 0 }}>What will happen</h2>
          <p>
            <strong>{preview.summary.ok}</strong> of {preview.summary.total} rows will be added; {preview.summary.skipped} will be skipped. Columns understood: {preview.columns.join(", ")}.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th scope="col">Row</th><th scope="col">Result</th><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Notes</th></tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 200).map((r) => (
                  <tr key={r.line}>
                    <td>{r.line}</td>
                    <td><span className={`badge ${OUTCOME_TONE[r.outcome]}`}>{OUTCOME_LABEL[r.outcome]}</span></td>
                    <td>{r.data?.fullName ?? "—"}</td>
                    <td>{r.data?.email ?? "—"}</td>
                    <td>{r.problems.join(" ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.rows.length > 200 ? <small>Showing the first 200 rows of {preview.rows.length}.</small> : null}
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} style={{ width: 20, minHeight: 20 }} />
            Also email an invitation to the app to members with an email address (the first 100)
          </label>
          <div className="row">
            <button className="btn primary" type="button" onClick={run} disabled={pending || importable === 0}>
              {pending ? "Importing…" : `Add ${importable} members`}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
