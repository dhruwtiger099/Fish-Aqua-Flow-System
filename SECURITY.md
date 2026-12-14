# Sinha Fisheries & Infrastructure security

## Current status

Local security hardening is implemented. This is not a claim that the hosted app,
Apps Script deployment, or Supabase project has been updated. Coordinate backend
and frontend deployment using the steps below. Existing farm workflows/screens
remain; saves now wait for acknowledgement and show failures instead of reporting
success before the remote write.

## Implemented in this repository

- FarmProvider mounts only after verified authentication and backend farm approval. Sheets do not sync on
  the login screen. Account switches unmount the previous provider.
- Supabase session restoration verifies the user online. Sign-out events clear
  farm caches, account changes isolate caches, and late responses from a previous
  session are rejected. Local development auth is explicit opt-in and never
  authorizes remote Sheets access.
- Sheets requests carry a short-lived access token in the POST body, not a URL.
  The browser checks security protocol version 2 before sending POSTs, preventing
  new read requests from being treated as inventory writes by an older backend.
- Security.gs verifies tokens through the configured Supabase Auth server and
  checks a server-controlled user-ID allowlist. Signup alone grants no farm access.
  User metadata is never used to grant roles.
- Admins retain current farm operations. Approved users can read operational
  sheets and submit feeding/expenses/uploads; they cannot modify inventory or
  read purchase, harvest and management audit records.
- Reads are capped at 500 rows per request; the existing All option requests
  sequential pages, including Master data.
- Write actions have fixed target sheets, nonnegative finite-number validation,
  server-calculated purchase totals, and formula escaping for sheet text.
- Uploads enforce size, MIME allowlist, sanitized filenames and file signatures.
- A script lock serializes writes. Feed deduction and received-purchase increments
  use current server stock. Direct adjustments require the expected previous
  stock, so stale edits fail with a conflict rather than overwriting silently.
- A private _Security Requests sheet records actor, action, request ID, digest and
  completion status. Replays of a completed request return its saved result.
  Changed-payload replays are rejected. Interrupted/failed writes require review.
- Failed feeding writes attempt to restore the prior stock while holding the lock.
- New received catalog purchases persist inventory, and fish purchases persist their
  auto-created lifecycle in Sheets before the client caches it. Duplicate business
  references are rejected to avoid collisions across devices.
- CSV exports neutralize formula text; attachment links accept HTTPS URLs only.
- Feeding, purchases, expenses, inventory and sales wait for remote acknowledgement
  before updating local records. Lifecycle saves/pond shifts also wait for success.
- Private Supabase keys are rejected in browser configuration. The local .env is
  ignored and removed from Git tracking; its local contents are preserved.
- Dependency overrides pin patched ws, cross-spawn and minimatch versions.
- public/_headers provides CSP, anti-framing, MIME-sniffing protection and other
  headers for hosts that support this format. Production error UI hides raw errors.

## Required Apps Script rollout

1. Back up the current spreadsheet and script deployment. Retain the app's current
   URL unless deliberately changing VITE_GOOGLE_SHEETS_WEB_APP_URL.
2. Add both google-apps-script/Code.gs and google-apps-script/Security.gs to the same
   Apps Script project. All script files share one global scope.
3. In Project Settings > Script Properties, configure:
   - SUPABASE_URL: this app's existing project URL (HTTPS *.supabase.co).
   - SUPABASE_PUBLISHABLE_KEY: public/publishable or legacy anon key, not service-role.
   - AUTHORIZED_USERS: JSON mapping verified Supabase user UUIDs to roles, e.g.
     {"<owner-user-uuid>":"admin","<worker-user-uuid>":"user"}.
   Never use email/name/user-editable metadata as the role source. Add the current
   owner's UUID as admin before cutover to retain the current workflow.
4. This adapter represents one farm per spreadsheet/script deployment. Use only
   that farm's approved users in its allowlist. Multi-farm SaaS isolation is the
   separate deferred Admin/Staff project in ADMIN_STAFF_APP_PLAN.md.
5. Authorize the script owner's Sheets/Drive and external-fetch scopes. Publish a
   new version on the existing web-app deployment. The deployment may be reachable
   publicly for browser compatibility, but all actual data operations require
   verified authentication. Retire any old executable deployments that still
   allow unauthenticated reads/writes; upgrading one URL does not revoke others.
6. Check GET ?action=securityStatus returns securityVersion 2. GET reads must fail;
   missing/invalid tokens and a valid-but-unapproved account must also fail.
7. Deploy the frontend only after the updated endpoint and allowlist work. The
   frontend intentionally refuses to use an older insecure data service.
8. Validate one feeding entry, stock adjustment, received purchase, expense,
   lifecycle shift, harvest, report export, and login/logout with the owner account.
   Verify an approved user cannot invoke admin operations directly.

## Database policy rollout

The current operational adapter is Sheets; adding SQL files does not protect it.
For the future PostgreSQL data path, apply the initial schema and reviewed baseline,
backfill farm ownership, then apply
supabase/migrations/20261213182334_harden_member_permissions.sql.

The new migration adds restrictive role guards, revokes browser audit inserts and
admin-table mutations, checks feeding/expense references against the same farm,
and prevents new unowned records without deleting existing unassigned rows.
It has not been applied or tested on the live database: the app's configured
Supabase project was not available through the connected account. Run a policy
matrix for admin, user, wrong farm and anonymous requests before enabling it.
A future server using a privileged key must enforce equivalent checks itself.

## Remaining deployment/architecture limits

- Apps Script, Auth dashboard settings, live RLS, hosting headers and backups require
  deployment access/configuration; local changes cannot activate them remotely.
- Enable email confirmation, appropriate Auth login limits and admin MFA in the
  actual Supabase project. Browser auth uses provider-managed sessions, not a newly
  implemented HttpOnly-cookie API. The /api/auth fallback server is not implemented.
- Sheets is not an ACID transactional database. Locks/deduplication/rollback reduce
  conflicts but cannot guarantee recovery from a process crash between separate
  sheet operations. Inspect REVIEW/PENDING ledger rows before manually retrying.
- The ledger records mutation identity/status, not a complete before/after history.
  Large ledgers, All reads, sustained traffic and Apps Script quotas need capacity
  testing. The rate limiter is per approved user and cache-based; it is not a WAF.
- File signatures do not prove a file is malware-free. Drive permissions remain
  private by default; review existing sharing separately.
- The first backend-approved admin login binds legacy unowned browser caches to that account so
  pre-existing local records are retained. Other roles cannot inherit unowned caches.
  Thereafter account switches clear them.
  Logout removes local-only records too: confirm required records are synchronized
  or exported before shared-device rollout. Local-only pond fields are not a new
  centralized multi-user data model.
- Farm cache remains in localStorage while signed in. Browser access/XSS/device
  compromise can expose it. The CSP still permits inline styles because the
  existing UI relies on them; scripts are restricted to self.
- .env may exist in old Git history. No service-role secret was found in the current
  frontend env; rotate any private credentials if they ever entered repository history.
- public/_headers is active only on compatible hosts. Verify real HTTP responses
  for CSP/HSTS/frame protection; configure equivalent headers on other platforms.

## Verification

- npm run test:security: isolated authentication, permissions, pagination, numeric
  validation, stock conflicts, duplicate prevention, rollback and upload tests.
- npm run test:browser: Playwright/Edge integration using mocked
  Auth and in-memory Sheets with the actual Apps Script handlers. No real data writes.
- npm run build and targeted ESLint checks.
- npm audit: rerun after dependency changes; advisory databases change over time.

No security test here is a live penetration test or a guarantee of zero outages.
