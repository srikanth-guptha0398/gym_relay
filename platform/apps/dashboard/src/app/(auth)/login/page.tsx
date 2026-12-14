import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string; reset?: string }> }) {
  const { next, expired, reset } = await searchParams;
  return (
    <div className="auth-card">
      <div className="gymmark">
        <i aria-hidden="true" />
        <strong>GymRelay</strong>
      </div>
      <h1>Sign in</h1>
      {expired ? <p className="msg" role="status">Your session ended. Please sign in again.</p> : null}
      {reset ? <p className="msg ok" role="status">Your password was changed. Sign in with the new one.</p> : null}
      <LoginForm next={next ?? ""} />
      <p>
        <Link href="/forgot-password">Forgot your password?</Link>
      </p>
    </div>
  );
}
