# Rotating attendance QR: specification

Status: **implemented** (2026-11-16, ADR-017). The reference implementation is `platform/services/api/src/qr/code.ts`; the test vectors are `platform/packages/contracts/vectors/rotating-qr.json` (generated, with a Kotlin copy the apps' tests check); the phone side is `shared/.../qr/RotatingCode.kt`.

## Goal
A member shows a QR on their phone; a staff member scans it with the dashboard on an ordinary phone; attendance is recorded for the day. A screenshot or a photo of the code must stop working within about a minute and a half, and the phone must be able to make codes with no connection.

## What the code contains
No name, no email, no member number, no login credential. A random public id for the membership, plus a short proof that changes every 30 seconds.

```
payload = "GR1" + "." + base64url(membership_public_id) + "." + base64url(tag)

membership_public_id : 16 random bytes, created once per membership, not sequential, not derivable from anything
window               : floor(unix_seconds / 30)
tag                  : first 10 bytes of HMAC-SHA256(key, "GRQ1" || membership_public_id || window as 8-byte big-endian)
key                  : per-membership key, see below
```
The payload is about 45 characters, which makes a small, easy-to-scan QR.

## Keys
The server holds one master key (a deployment secret, never in the database or the repository). Per-membership key:

```
key = HKDF-SHA256(master_key, salt = none, info = "gymrelay-qr-v1" || membership_public_id || key_version as 4-byte big-endian, length 32)
```
The database stores only the `key_version` and the public id. A database leak therefore exposes no code keys. After login the member's device receives its own `key` over TLS and keeps it in the Android Keystore or the iOS Keychain; it generates codes locally.

## Verification (server only)
1. Parse the payload; wrong shape, wrong length or wrong prefix gives the generic failure.
2. Look up the membership by `membership_public_id`. Unknown id gives the **same** generic failure as a bad tag, so ids cannot be enumerated.
3. Derive the key for the stored `key_version`.
4. Compute the tag for windows `now - 1`, `now` and `now + 1` and compare with a **constant-time** comparison. Any match is valid, so a code is accepted for up to about 90 seconds.
5. Check, in order and with specific results for authorised staff only: the scanner's role and gym, the membership's gym, its status (active) and dates.
6. Record the attendance in one transaction with a unique key on (membership, gym-local date) so repeats, retries and concurrent scans credit once. Also record the scan event with the matched window so one code is never counted as two scans.
7. Rate-limit the scan endpoint per staff user and per gym. Never log the payload or any key.

## Rotation and revocation
Raising `key_version` invalidates every code made with the old key at once (lost phone, member removed). The device fetches the new key on its next online use. Rotation is an audited staff action.

## Clock handling
Phones can be wrong. The app stores the offset between the phone clock and the server clock from its last online exchange and applies it when generating. If the offset is larger than the 30 second tolerance and cannot be corrected (no recent exchange), the app shows a plain message asking the member to check the phone's date and time.

## Offline staff scanning
The server holds the master key, so a staff phone cannot verify a code by itself, and distributing keys to staff phones is rejected. An offline scan is therefore queued as **unverified** (with the scan time and a device-stamped receipt), shown as pending, and verified by the server when the phone reconnects. It is never shown as confirmed while offline. A window that has expired by then is flagged for review rather than silently accepted.

## What this does and does not prove
Staff-assisted presence, as the handoff says: someone with the member's phone was at the desk within the last minute and a half. It is not biometric proof and not proof of a workout. A member who hands their unlocked phone to a friend can still check in for them; staff see the member's name and number on screen to catch that. Identity photos are out of scope (ADR: no member images).

## Decisions on the open points (M1)
- Kotlin crypto: plain Kotlin SHA-256 and HMAC-SHA-256, checked against the NIST and RFC 4231 vectors (no library, no platform code). The phone never needs HKDF: the server derives the member's key and sends it.
- Scan screen: name, number, status and a clear result with sound and vibration, in the dashboard.
- Digits as an alternative to the QR: not built. Manual check-in by name or number covers a phone that will not cooperate.
