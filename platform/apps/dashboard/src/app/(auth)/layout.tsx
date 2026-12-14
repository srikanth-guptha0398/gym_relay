import type { ReactNode } from "react";

/** Pages for people who are not signed in yet: sign in, forgot password, and invitation links. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <main id="content" style={{ width: "100%", maxWidth: 420, padding: 0 }}>
        {children}
      </main>
    </div>
  );
}
