import type { Metadata } from "next";
import { SubmitButton } from "../../../components/forms";
import { signOutAction } from "../actions";

export const metadata: Metadata = { title: "No access" };

export default function NoAccessPage() {
  return (
    <div className="auth-card">
      <h1>This dashboard is for gym staff</h1>
      <p>Your account is not part of a gym's team. If you are a member, use the GymRelay app on your phone. If you should have staff access, ask your gym owner to invite you.</p>
      <form action={signOutAction}>
        <SubmitButton variant="plain">Sign out</SubmitButton>
      </form>
    </div>
  );
}
