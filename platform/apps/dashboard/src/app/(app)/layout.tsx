import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { GymSwitcher } from "../../components/gym-switcher";
import { Nav } from "../../components/nav";
import { requireStaff } from "../../lib/server";
import { signOutAction } from "../(auth)/actions";

const ROLE_LABEL = { owner: "Owner", admin: "Admin", trainer: "Trainer", reception: "Reception" } as const;

/** The signed-in staff area. The gym's own brand colour tints the accents. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const s = await requireStaff();
  const brand = { "--accent": s.accent.color, "--accent-ink": s.accent.ink } as CSSProperties;
  return (
    <div className="shell" style={brand}>
      <header className="topbar">
        <Link className="brand" href="/">
          GymRelay
        </Link>
        {s.gyms.length > 1 ? <GymSwitcher gyms={s.gyms} current={s.gym.gymId} /> : <strong>{s.gym.gymName}</strong>}
        <span className="badge">{ROLE_LABEL[s.gym.role]}</span>
        <span className="spacer" />
        <span className="badge who" title={s.user.email ?? ""}>{s.user.displayName ?? s.user.email}</span>
        <form action={signOutAction}>
          <button type="submit" className="btn small">
            Sign out
          </button>
        </form>
      </header>
      <Nav />
      <main id="content">{children}</main>
    </div>
  );
}
