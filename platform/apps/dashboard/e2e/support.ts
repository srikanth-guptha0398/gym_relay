import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { makePayload, publicIdBytes } from "../../../services/api/dist/qr/code.js";

export const API = "http://127.0.0.1:8787";
export const MAILBOX = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
export const PASSWORD = "a-long-test-password-1";
const platformRoot = join(import.meta.dirname, "../../..");

export const unique = (): string => randomUUID().slice(0, 8);

/** Creates a gym with the platform operator's command, exactly as the operator would, and returns the owner's invitation link. */
export function createGymWithCli(name: string, ownerEmail: string): string {
  const output = execFileSync("pnpm", ["gym:create", "--name", name, "--owner-email", ownerEmail], { cwd: platformRoot, encoding: "utf8" });
  const link = /https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43}/.exec(output)?.[0];
  if (!link) throw new Error(`no invitation link in the command's output:\n${output}`);
  return link;
}

/** The newest email sent to an address, from the local inbox (waits a moment for delivery). */
export async function emailTo(address: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const found = (await (await fetch(`${MAILBOX}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`)).json()) as { messages?: { ID: string }[] };
    const first = found.messages?.[0];
    if (first) return ((await (await fetch(`${MAILBOX}/api/v1/message/${first.ID}`)).json()) as { Text: string }).Text;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email arrived for ${address}`);
}

export const inviteLinkIn = (text: string): string => {
  const link = /https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43}/.exec(text)?.[0];
  if (!link) throw new Error("no invitation link in the email");
  return link;
};

async function post<T>(path: string, body: unknown, token?: string): Promise<{ status: number; body: T }> {
  const response = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, body: (await response.json()) as T };
}

/** What the member's phone does: accept the invitation from the emailed link, then fetch the key and make a current code. */
export async function memberAcceptsAndMakesCode(inviteLink: string, name: string): Promise<{ payload: string; gymId: string }> {
  const token = inviteLink.slice(-43);
  const accepted = await post<{ session: { accessToken: string } | null; gymId: string }>("/v1/invitations/accept", { token, password: PASSWORD, displayName: name });
  if (accepted.status !== 200 || !accepted.body.session) throw new Error(`accepting failed: ${JSON.stringify(accepted)}`);
  const { gymId } = accepted.body;
  const keyResponse = await fetch(`${API}/v1/member/qr-key?gymId=${gymId}`, { headers: { authorization: `Bearer ${accepted.body.session.accessToken}` } });
  const key = (await keyResponse.json()) as { publicId: string; key: string; serverTimeSeconds: number };
  const payload = makePayload(Buffer.from(key.key, "base64"), publicIdBytes(key.publicId), Math.floor(key.serverTimeSeconds / 30));
  return { payload, gymId };
}
