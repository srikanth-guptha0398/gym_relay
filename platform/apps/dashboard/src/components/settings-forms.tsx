"use client";

import { checkBrandColor, parseHex } from "@gymrelay/contracts";
import { useActionState, useState } from "react";
import { inviteStaffAction, updateGymAction, updateThemeAction } from "../app/(app)/settings/actions";
import { idle } from "../lib/form";
import { Field, FormMessage, SubmitButton } from "./forms";

export function GymForm({ name, timezone, zones }: { name: string; timezone: string; zones: string[] }) {
  const [state, action] = useActionState(updateGymAction, idle);
  return (
    <form action={action} className="stack" noValidate>
      <Field label="Gym name" name="name" defaultValue={name} required error={state.fieldErrors?.name} />
      <div className="field">
        <label htmlFor="f-timezone">Time zone</label>
        <input id="f-timezone" name="timezone" list="zones" defaultValue={timezone} aria-describedby="tz-hint" />
        <datalist id="zones">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        <small id="tz-hint" className={state.fieldErrors?.timezone ? "bad" : undefined}>
          {state.fieldErrors?.timezone ?? "Decides which day a visit counts for. For India, Asia/Kolkata."}
        </small>
      </div>
      <FormMessage state={state} />
      <div className="row">
        <SubmitButton pendingText="Saving…">Save</SubmitButton>
      </div>
    </form>
  );
}

/** Colour picker with an instant readability check, so a colour that would hide text is caught before it is saved. */
export function ThemeForm({ color }: { color: string }) {
  const [state, action] = useActionState(updateThemeAction, idle);
  const [value, setValue] = useState(color.toUpperCase());
  const check = parseHex(value) ? checkBrandColor(value) : null;
  const problem = value.length > 0 && !check ? "Use a colour like #4FD1C5." : check && !check.ok ? "This colour would make text hard to read in the app." : null;
  return (
    <form action={action} className="stack" noValidate>
      <div className="row">
        <div className="field">
          <label htmlFor="pc-picker">Pick a colour</label>
          <input id="pc-picker" type="color" value={check ? value.toLowerCase() : "#4fd1c5"} onChange={(e) => setValue(e.target.value.toUpperCase())} />
        </div>
        <div className="field">
          <label htmlFor="pc">Or type it</label>
          <input id="pc" name="primaryColor" value={value} onChange={(e) => setValue(e.target.value.trim())} maxLength={7} style={{ width: 130 }} aria-invalid={problem ? true : undefined} aria-describedby="pc-note" />
        </div>
        {check ? (
          <span className="preview" style={{ background: value, color: check.labelColor }} aria-hidden="true">
            Sample button
          </span>
        ) : null}
      </div>
      <small id="pc-note" className={problem ? "bad" : undefined}>
        {problem ?? (check ? `Readable: ${check.onBackground.toFixed(1)}:1 against the app background, ${check.bestLabel.toFixed(1)}:1 for button text.` : "")}
      </small>
      <FormMessage state={state} />
      <div className="row">
        <SubmitButton pendingText="Saving…">Save colour</SubmitButton>
      </div>
    </form>
  );
}

export function InviteStaffForm({ canInviteOwner }: { canInviteOwner: boolean }) {
  const [state, action] = useActionState(inviteStaffAction, idle);
  return (
    <form action={action} className="stack" noValidate>
      <div className="grid">
        <Field label="Email" name="email" type="email" required error={state.fieldErrors?.email} />
        <div className="field">
          <label htmlFor="inv-role">Role</label>
          <select id="inv-role" name="role" defaultValue="trainer">
            <option value="trainer">Trainer</option>
            <option value="reception">Reception</option>
            <option value="admin">Admin</option>
            {canInviteOwner ? <option value="owner">Owner</option> : null}
          </select>
        </div>
      </div>
      <FormMessage state={state} />
      <div className="row">
        <SubmitButton pendingText="Sending…">Send invitation</SubmitButton>
      </div>
    </form>
  );
}
