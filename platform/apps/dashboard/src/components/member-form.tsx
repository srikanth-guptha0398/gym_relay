"use client";

import { useActionState } from "react";
import type { ActionState } from "../lib/form";
import { idle } from "../lib/form";
import { Field, FormMessage, SubmitButton } from "./forms";

export interface MemberValues {
  fullName: string;
  email: string;
  phone: string;
  memberNumber: string;
  startDate: string;
  endDate: string;
  status: string;
}

export const emptyMember: MemberValues = { fullName: "", email: "", phone: "", memberNumber: "", startDate: "", endDate: "", status: "active" };

export function MemberForm({ action, values, editing, emailLocked }: { action: (state: ActionState, data: FormData) => Promise<ActionState>; values: MemberValues; editing: boolean; emailLocked?: boolean }) {
  const [state, formAction] = useActionState(action, idle);
  const e = state.fieldErrors ?? {};
  return (
    <form action={formAction} className="stack" noValidate>
      <Field label="Full name" name="fullName" defaultValue={values.fullName} required autoFocus={!editing} error={e.fullName} />
      <div className="grid">
        <Field label="Email" name="email" type="email" defaultValue={values.email} error={e.email} readOnly={emailLocked} hint={emailLocked ? "Has an account, so the email cannot change here." : "Needed to invite them to the app."} />
        <Field label="Phone" name="phone" type="tel" defaultValue={values.phone} error={e.phone} />
        <Field label="Member number" name="memberNumber" defaultValue={values.memberNumber} error={e.memberNumber} hint={editing ? undefined : "Leave blank to number automatically."} />
      </div>
      <div className="grid">
        <Field label="Membership starts" name="startDate" type="date" defaultValue={values.startDate} error={e.startDate} />
        <Field label="Membership ends" name="endDate" type="date" defaultValue={values.endDate} error={e.endDate} />
        {editing ? (
          <div className="field">
            <label htmlFor="f-status">Status</label>
            <select id="f-status" name="status" defaultValue={values.status}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="expired">Expired</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        ) : null}
      </div>
      <FormMessage state={state} />
      <div className="row">
        <SubmitButton pendingText="Saving…">{editing ? "Save changes" : "Add member"}</SubmitButton>
      </div>
    </form>
  );
}
