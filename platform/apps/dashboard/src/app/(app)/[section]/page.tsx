import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findSection, SECTIONS } from "../../../lib/sections";

type Props = { params: Promise<{ section: string }> };

export function generateStaticParams() {
  return SECTIONS.filter((section) => !section.built).map((section) => ({ section: section.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const section = findSection((await params).section);
  return { title: section?.label ?? "Not found" };
}

export default async function UnavailableSectionPage({ params }: Props) {
  const section = findSection((await params).section);
  if (!section || section.built) notFound();
  return (
    <>
      <h1>{section.label}</h1>
      <section className="card">
        <p>
          <strong>Not built yet.</strong> This section arrives with: {section.arrivesIn}.
        </p>
        {section.featureFlagged ? <p>When it ships it will be switched on per gym, and members opt in.</p> : null}
      </section>
    </>
  );
}
