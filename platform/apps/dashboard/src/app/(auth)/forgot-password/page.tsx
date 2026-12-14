import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "./form";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <div className="auth-card">
      <h1>Reset your password</h1>
      <p>Enter the email you use for GymRelay. If it has an account, we will send a link to choose a new password.</p>
      <ForgotForm />
      <p>
        <Link href="/login">Back to sign in</Link>
      </p>
    </div>
  );
}
