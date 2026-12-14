#!/usr/bin/env python3
"""Exits 1 and names the term if a forbidden term appears anywhere in the raw bytes of a binary file.

Searches each term as plain bytes (Android dex files, C strings) and as UTF-16 little-endian (Kotlin/Native keeps string
constants in UTF-16), case-insensitively. Used by scan-content.sh on built packages. Standard library only.
"""
import sys

TERMS = [
    "nippard", "jeffn", "jeff n", "jeff_n", "jeff-n", "recomp_jeff", "source_programs",
    "ultimate push", "ultimate_push", "ultimate-push", "ppl system", "ppl_system", "ppl-system",
    "repdb", "workout_media",
]


def main() -> int:
    path = sys.argv[1]
    with open(path, "rb") as handle:
        data = handle.read().lower()
    for term in TERMS:
        if term.encode("ascii") in data or term.encode("utf-16-le") in data:
            print(term)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
