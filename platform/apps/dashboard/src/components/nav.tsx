"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SECTIONS } from "../lib/sections";

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Sections">
      {SECTIONS.map((section) => {
        const href = section.slug === "overview" ? "/" : `/${section.slug}`;
        const current = pathname === href;
        return (
          <Link key={section.slug} href={href} aria-current={current ? "page" : undefined}>
            {section.label}
            {section.built ? null : <span className="soon">soon</span>}
          </Link>
        );
      })}
    </nav>
  );
}
