import type { ScanResult } from "@gymrelay/contracts";

const WHY: Record<string, string> = {
  invalid_code: "The code is not valid. It may have expired: ask the member to open the code again, or use manual check-in.",
  not_active: "This membership is not active.",
  unknown_member: "No such member.",
};

/** The answer a staff member glances at: large, with a clear colour and words, never colour alone. */
export function ScanResultCard({ result }: { result: ScanResult }) {
  const tone = result.outcome === "credited" ? "credited" : result.outcome === "already_credited" ? "already" : "rejected";
  const title = result.outcome === "credited" ? "Checked in" : result.outcome === "already_credited" ? "Already checked in today" : "Not accepted";
  return (
    <div className={`result ${tone}`} role="status" aria-live="assertive">
      <strong>{title}</strong>
      {result.member ? (
        <p style={{ margin: "6px 0 0", color: "var(--text)" }}>
          {result.member.fullName}
          {result.member.memberNumber ? ` · ${result.member.memberNumber}` : ""} · {result.member.status}
        </p>
      ) : null}
      {result.reason ? <p style={{ margin: "6px 0 0" }}>{WHY[result.reason] ?? "Something was not right."}</p> : null}
      {result.replayed ? <small>This was a repeat of a scan already recorded.</small> : null}
    </div>
  );
}
