import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <div className="auth-card">
      <h1>Choose a new password</h1>
      <ResetForm />
      <p>
        <Link href="/login">Back to sign in</Link>
      </p>
    </div>
  );
}
