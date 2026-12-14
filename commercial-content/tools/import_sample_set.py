#!/usr/bin/env python3
"""Builds the development exercise catalog from the owner-supplied sample set (workout_media/sample-set).

Reads the sample's JSON, checks the media files against the checksums in the manifest, and writes the normalized entry to
commercial-content/catalog/dev-exercises.json. Standard library only. Safe to re-run: the output is replaced.

The sample's text and media are used as dev placeholders (see docs/decisions.md ADR-004). Vendor "substitutions" are kept
as unreviewed candidates only: they are inputs to review, never automatic advice. Nothing here is publishable.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = ROOT / "workout_media" / "sample-set"
MANIFEST = ROOT / "commercial-content" / "manifests" / "dev-placeholders.json"
OUT = ROOT / "commercial-content" / "catalog" / "dev-exercises.json"

# Our own wording for the parts the sample does not provide. Kept apart so it is clear which text is ours.
ORIGINAL_ADDITIONS = {
    "0025": {
        "internalExerciseId": "dev-barbell-bench-press",
        "breathing": "Breathe in on the way down, out as you press.",
        "commonMistakes": [
            "Bouncing the bar off the chest",
            "Letting the hips lift off the bench",
            "Flaring the elbows straight out to the sides",
        ],
    }
}

# How the load of each equipment type is recorded; a reviewer confirms this per exercise before anything is published.
LOAD_CONVENTION = {"barbell": "total-bar-load-kg", "dumbbell": "per-dumbbell-kg", "cable": "stack-or-plate-kg", "machine": "machine-setting-kg"}


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.strip().lower()).strip("-")


def sentence(text: str) -> str:
    text = text.strip()
    return text[:1].upper() + text[1:]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    if not SAMPLE.is_dir():
        print("workout_media/sample-set is missing; nothing to import.", file=sys.stderr)
        return 1
    manifest = json.loads(MANIFEST.read_text())
    files_by_id = {entry["internalExerciseId"]: entry["files"] for entry in manifest["entries"]}

    exercises = []
    for source_path in sorted(SAMPLE.glob("[0-9][0-9][0-9][0-9].json")):
        raw = json.loads(source_path.read_text())
        extra = ORIGINAL_ADDITIONS[raw["id"]]
        internal_id = extra["internalExerciseId"]

        # Integrity: every media file listed in the manifest must exist and match its recorded checksum.
        for entry in files_by_id.get(internal_id, []):
            path = ROOT / entry["path"]
            if not path.is_file() or sha256(path) != entry["sha256"]:
                print("Checksum mismatch or missing file: " + entry["path"], file=sys.stderr)
                return 1

        taxonomy = raw.get("taxonomy", {})
        required = [slug(item) for item in raw.get("requiredEquipment", [])]
        equipment = slug(raw.get("equipment", ""))
        exercises.append(
            {
                "internalExerciseId": internal_id,
                "sourceId": raw["id"],
                "name": sentence(raw["name"]),
                "description": raw.get("description"),
                "difficulty": raw.get("difficulty"),
                "category": raw.get("category"),
                "bodyPart": raw.get("bodyPart"),
                "primaryMuscles": [raw["target"]] if raw.get("target") else [],
                "secondaryMuscles": raw.get("secondaryMuscles", []),
                "movementPattern": taxonomy.get("movementPattern"),
                "movementFamily": taxonomy.get("movementFamily"),
                "mechanic": taxonomy.get("mechanic"),
                "laterality": taxonomy.get("laterality"),
                "bodyPosition": taxonomy.get("bodyPosition"),
                "benchAngle": taxonomy.get("benchAngle"),
                "assistance": raw.get("assistance"),
                # ALL of "all" is needed; ANY of each "anyOf" group is enough. Unknown is never permission.
                "equipmentRequirements": {
                    "all": required,
                    "anyOf": [],
                    "optional": [slug(item) for item in raw.get("optionalEquipment", [])],
                    "support": [slug(item) for item in raw.get("support", [])],
                },
                "loadConvention": LOAD_CONVENTION.get(equipment, "unknown"),
                "instructions": raw.get("instructions", []),
                "breathing": extra["breathing"],
                "commonMistakes": extra["commonMistakes"],
                "aliases": raw.get("aliases", []),
                "candidateAlternatives": [
                    {
                        "sourceId": sub["id"],
                        "name": sub["name"],
                        "kinds": sub.get("type", []),
                        "reasons": sub.get("reasons", []),
                        "conditions": sub.get("conditions", []),
                        "reviewState": "unreviewed",
                    }
                    for sub in raw.get("substitutions", [])
                ],
                "progressions": raw.get("progressions", []),
                "regressions": raw.get("regressions", []),
                "media": [internal_id],
                "provenance": {
                    "text": "sample-set JSON, except breathing and commonMistakes, which are original GymRelay wording",
                    "licenseStatus": manifest["entries"][0]["licenseStatus"],
                },
                "reviewState": "draft",
                "publishable": False,
            }
        )

    catalog = {
        "$comment": "Generated by commercial-content/tools/import_sample_set.py from the owner-supplied sample set. Dev placeholder. Instructional content needs a qualified reviewer before any public use (handoff section 7).",
        "schemaVersion": 2,
        "exercises": exercises,
    }
    OUT.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
    print("Wrote %d exercise(s) to %s" % (len(exercises), OUT.relative_to(ROOT)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
