export interface Section {
  slug: string;
  label: string;
  /** Built sections render real content. Unbuilt ones are shown honestly as unavailable, never as a fake working screen. */
  built: boolean;
  /** The roadmap milestone that delivers it, shown on the unavailable page. */
  arrivesIn: string;
  /** Behind a per-gym feature flag when it ships. */
  featureFlagged?: boolean;
}

// Order follows docs/CLAUDE_TECHNICAL_HANDOFF.md section P1 (dashboard navigation).
export const SECTIONS: readonly Section[] = [
  { slug: "overview", label: "Overview", built: true, arrivesIn: "Foundation" },
  { slug: "members", label: "Members", built: true, arrivesIn: "Identity and onboarding" },
  { slug: "plans", label: "Plans", built: false, arrivesIn: "Templates and plan builder" },
  { slug: "library", label: "Library", built: false, arrivesIn: "Exercise library" },
  { slug: "equipment", label: "Equipment", built: false, arrivesIn: "Exercise library" },
  { slug: "attendance", label: "Attendance", built: true, arrivesIn: "Walking skeleton: rotating QR scan" },
  { slug: "reports", label: "Reports", built: false, arrivesIn: "Reports and attention queue" },
  { slug: "announcements", label: "Announcements", built: false, arrivesIn: "Announcements and notifications" },
  { slug: "challenges", label: "Challenges", built: false, arrivesIn: "Optional challenges", featureFlagged: true },
  { slug: "settings", label: "Settings", built: true, arrivesIn: "Identity and onboarding" },
];

export function findSection(slug: string): Section | undefined {
  return SECTIONS.find((section) => section.slug === slug);
}
