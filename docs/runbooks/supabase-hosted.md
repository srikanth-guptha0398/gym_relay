# Hosted Supabase project (not created yet)

Nothing hosted exists. This is the checklist for when the owner creates the project on their own Supabase account (ADR-007). Free tier for development and demos; paid before the first trial hand-off.

## Create
- Region: Mumbai (closest to the members; also helps with data-residency questions). Record the region in `implementation_status.md`.
- Keep the database password, service keys and the QR master key in a password manager. They never go into git, chat or logs.

## Required settings
1. **Switch off the Data API** (the generated REST endpoints) for the project. The API service is the only way in (ADR-006). The local stack already runs this way.
2. Apply the migrations from `platform/supabase/migrations` in order. The foundation migration creates the restricted role `gymrelay_api` without a password.
3. Set that role's password from your own value: `alter role gymrelay_api password '...'` in the SQL editor. Use the **pooler** connection string with the role's name; run the API with that as `DATABASE_URL`.
4. Auth: email and password; email confirmation on; set the site URL and redirect URLs to the dashboard and the app links; custom SMTP before real invitations (the built-in sender is for testing only).
5. Require MFA for owner and admin accounts before any production pilot.

## Free tier caveats (verify against Supabase's current plan page at upgrade time)
- Projects may pause after a period of inactivity; keep the demo project active before a presentation.
- Automatic backups may not be included; do not keep real member data there.

## Before the first trial hand-off (milestone M7)
Move to a paid plan, confirm backups, run a restore drill into a separate project with synthetic data, and re-run the full test suite against the hosted configuration.
