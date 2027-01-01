# Security hardening — review branch, not a production certification

Base: `d9fc421ad2e6e5d53fc0871d61f5974cc30b81ee` (2026-09-16).

## Changes in this branch

- Password login rejects ambiguous identities instead of selecting the first
  tenant. An optional organization slug scopes lookup; the login form exposes it.
- The login form now accepts an authenticator code, which the backend already
  required for accounts with TOTP enabled.
- New TOTP secrets are encrypted with the configured seal key. Legacy plaintext
  secrets remain readable; re-enroll them to migrate. Corrupted sealed values
  fail closed. Disabling TOTP requires a valid existing authenticator code.
- Global maintenance and full-database backups require a currently active
  system administrator, checked in the database, not only a stale JWT claim.
  Existing scheduled maintenance created by a non-system-admin, disabled or
  deleted account is disabled on its next execution attempt.
- Unclaimed proxy sessions no longer grant input to arbitrary tenant users.
- Webhook list responses redact secrets, including legacy plaintext values.
- Environment booleans parse `false`/`0` correctly and reject unknown values.
- Refresh requests now have a timeout, like ordinary API requests.
- API runtime includes PostgreSQL 17 client tools for the bundled PostgreSQL 16
  server. Backups persist in a Compose volume; configuration is passed through.
  Prisma-only connection options are stripped from the pg_dump connection URI,
  and the password is passed through PGPASSWORD rather than argv.
- Compose requires an explicitly configured initial admin password and defaults
  its web build to live mode when no override is supplied. The example .env still
  selects mock mode for UI development; full deployments must set live.
- Helm passes all required signing/sealing/enrollment keys; two missing secrets
  now fail at template rendering. This does NOT make the chart turnkey.
- Internal custom CA trust requires an explicit image-build opt-in.
- Installer/update failures no longer print a misleading success message after
  failed health checks or failed source updates.

## Operational changes to review before merging

1. Configure ASHA_SEED_ADMIN_PASSWORD even on existing Compose installations.
   The idempotent seed does not reset an existing account password.
2. Configure Helm `secrets.sealKey` and `secrets.guacCrypt` and replace all other
   shipped development secrets. Preserve the existing seal key on upgrades.
3. Tenant administrators lose global maintenance/backup access intentionally.
4. Rebuild API/web/proxy images together. An old client cannot disable TOTP
   without sending a code. Test ordinary and staged launches through real Traefik.
5. Preserve the backup volume and the seal key separately. Local dumps are not
   an off-site backup strategy. Perform a restore drill before production use.
6. Custom CA images require reviewed certs and `INSTALL_CUSTOM_CAS=1`.

## Verification (2026-09-22)

- Node 24.19.0, pinned pnpm 9.15.9; lockfile unchanged.
- Vitest: 105 files, 1,102 tests passed, zero failures (JSON reporter).
- `turbo run typecheck --concurrency=4`: all 25 tasks passed, including
  production builds of the web app, API, agent, proxy and shared packages.
- `pnpm lint`: passed; three existing root ESLint warnings and 15 existing
  Next.js React-hook warnings remain. No lint errors.
- Locale parity: 2,323 keys each in English, German and Persian.
- Shell syntax checks on both modified scripts and `git diff --check`: passed.
- Docker and Helm executables were unavailable. Container builds, Helm
  rendering/install, real database restore and browser/stream E2E were not run.
  GitHub CI runs on Node 20; its result must be reviewed separately.
- Optional native SSH acceleration failed to compile in this environment;
  dependency installation succeeded with its JavaScript fallback.

Use the matching PostgreSQL 17 restore client when inspecting these custom
archives, and validate restoration against the intended target server version.

## Second round (2026-09-25)

Re-verified against the tree as it stands, not against the notes above. Seven of
the eight claims in "Changes in this branch" still hold; none of the four commits
merged after PR #84 touched `apps/api`, `packages` or `apps/connection-proxy` at
all. The password-login ambiguity fix is the incomplete one: login now refuses to
guess between two matching rows, but `users.service.update` and the SCIM writers
still check a new username only against the `username` column, so a USER_EDIT
holder can manufacture the collision inside one organization and lock an account
out permanently. That is listed below rather than fixed here.

Fixed in this round:

- Refresh rotation and TOTP consumption are atomic. Both guards read a row,
  decided, and wrote the decision back, and the guarantee lived in the gap. The
  precondition now travels inside the UPDATE. Refresh additionally distinguishes a
  two-tab race from a replay: a live sibling token younger than ten seconds is
  served and recorded as `auth.refresh_race_graced`, everything else still burns
  the family. Step-up previously recorded no use at all, so a code observed once
  could elevate repeatedly for the rest of its window.
- The audio stream URL no longer carries a full API bearer. The route was already
  authorised by the session cookie and never read the parameter.
- `PGPASSWORD` is no longer forced to the empty string when `DATABASE_URL` carries
  no password, which previously overrode `.pgpass` and the ambient environment.

## Two-factor round (2026-12-16)

- Users can no longer switch their own TOTP off. A stolen session plus one
  observed code was enough to strip the factor; `DELETE /auth/2fa/totp` now
  answers 403 and removal is `POST /users/:id/2fa/reset` (USER_EDIT, audited as
  `user.2fa_reset`). A non-system-admin can neither reset their own factor nor a
  system admin's. The reset also revokes the user's refresh tokens. This replaces
  the "disabling requires a valid code" note above.
- Ten one-time backup codes per enrollment, stored as sha256 of the normalised
  code, spent with a conditional UPDATE like the TOTP window. A wrong backup code
  gets the same answer as a wrong TOTP.
- `security.requireMfa` is enforced at password login. An account without a
  confirmed TOTP gets a 401 carrying a ten-minute setup token (`typ: mfa-setup`)
  instead of a session; the HTTP guard, the session gateway and the
  connection-proxy all refuse a token with a `typ`, so it is good for the two
  setup calls only. Confirming a pending method is a conditional UPDATE, so a
  double submit cannot hand out two sets of backup codes.

Still open from this round: SSO, LDAP and passkey sign-ins do not enforce
`security.requireMfa`, and LDAP does not ask for an enrolled TOTP either.

## Sign-in round (2026-12-24)

- A spent refresh token is answered once more for two minutes after its rotation,
  as long as nothing minted since has been used, and recorded as
  `auth.refresh_retry_graced`. A reload or a dropped line loses the first answer
  after the rotation is done, and treating the retry as theft signed the user out.
  The price is that a token stolen in those two minutes is served as well. After
  that, or once the successor has been rotated, the family still burns.
- Signing out revokes the whole rotation family instead of the one token sent.
- Access tokens name their sign-in (`sid`, the rotation family). The
  connection-proxy leaves it in Redis while the owner's desktop is open, and the
  idle reaper spares such a session only while that family is live and the account
  active. A sign-out, a password change or a disabled account therefore still ends
  an open desktop within the idle limit, as before.

## Windows app round (2026-12-27)

- The Windows app can open an RDP desktop in the Remote Desktop client of Windows
  (`rdp.nativeClient`, off unless an admin sets it). That connection is encrypted
  from the PC to the host, and the proxy only carries it: no clipboard or file
  rule, no watermark, no observation and no recording reach it. A desktop whose
  workspace has any of those restrictions is refused a ticket for that reason.
- `/tunnel/:kasmId` on the connection-proxy accepts a ticket (`typ: native`) and
  nothing else. It lives for 60 seconds, is bound to user, organization and
  session, is spent once in Redis (an unreachable Redis refuses it) and travels in
  the Authorization header, which a web page cannot set on a WebSocket. The target
  comes from the session record. Every ticket is audited as
  `session.native_connect`.
- On the PC the tunnel ends on a loopback port that takes one connection at a time.
  Another program of the same user could dial it before the Remote Desktop window
  does, and would then face the sign-in of the Windows host.
- The app refuses a server certificate that Windows does not trust, has no way to
  skip that, and gives pages no access to Node.js. It answers the bridge only to
  the main window and only on the origin of the configured server.

Still open from this round: the installer is not code-signed, so its updates rest
on GitHub's account security and TLS alone.

## Mac app round (2026-12-28)

- The Mac app is the same program with the same limits on what a page may do. It
  has no Remote Desktop client of its own, asks for no tunnel ticket and opens no
  port.
- An administrator fixes the server address through managed preferences, which a
  user cannot change.

## Remote Desktop gateway round (2026-12-28)

- `rdp.nativeClient` now also covers downloaded `.rdp` files, which reach their host
  through `/remoteDesktopGateway/` on the connection-proxy. It stays off unless an
  admin sets it. What it trades away is the same as for the Windows app: the proxy
  carries an encrypted connection it cannot observe, record or restrict.
- The file holds a token (`typ: gateway`, 12 hours) for one session of one user. It
  opens nothing by itself. For every connection the proxy trades it at the API for
  the single-use ticket of the Windows app, and the API checks again that the
  account is active, may launch sessions and is still signed in with the sign-in the
  file came from, that the session runs and that the setting is on.
- Whoever holds the file can therefore reach the sign-in of that one Windows host
  until the session ends or its owner signs out. Windows still asks for a password.
- The gateway ignores the host a client asks for: the target comes from the session
  record. It offers no UDP and no older two-request transport.
- Files and connections are audited as `session.rdp_file` and
  `session.native_connect`, the latter with `via: gateway`.

Since 1.9.2 the Mac app is signed with a Developer ID, notarized and runs with the
hardened runtime. It holds two exceptions, JIT for JavaScript and the microphone;
code of another signature does not load into it. An update installs only if it
carries a signature of the same team. Certificate and notary key are secrets of the
environment `release`, out of reach for pull requests.

Still open from this round: its cookies are not encrypted on disk; the sign-in is in
localStorage, as below.

## Still open — not claimed fixed

- Browser refresh/access-token storage: migrate localStorage credentials to an
  HttpOnly refresh-cookie design with CSRF controls and multi-tab rotation tests.
  Do it in one change — the cookie, CSRF, the SSO callback and logout revocation
  are one migration, and `session-auth.controller` already demonstrates the cookie
  pattern this would follow.
- Access tokens in stream URLs: the audio case is fixed, `/connect` is not. There
  the token is load-bearing, so it needs purpose-bound short-lived tickets across
  proxy, reconnect, observer and ownership flows, deployed web-before-proxy. Session
  cookies also need revocation/lifecycle tests, not just JWT signature checks.
- Within-tenant username collisions: `users.service.update` and the SCIM write
  paths check only the `username` column where `create` checks both, so the
  fail-closed login check can be turned into a permanent account lockout.
- Complete multi-tenant identity design for passkeys, federation and public
  account discovery; the password lookup fix is not a full identity redesign.
- Tenant scoping on bulk/upsert/nested/raw operations and optional-org models;
  real PostgreSQL cross-tenant integration tests; RLS remains inactive.
- SSRF protection for operator-configured registry/webhook/provider endpoints:
  define intentional private-network access, then enforce DNS/IP/redirect rules
  and response-size limits. Do not blindly block legitimate internal services.
- Durable queues/reconciliation, distributed scheduler locks and shared SSO/
  WebAuthn challenges before enabling API replicas or HPA.
- Docker/Traefik/guacd E2E, migration/restore drills, Helm install tests,
  dependency/container scanning and real provider smoke tests. The web interface
  itself has now been exercised in a real browser, but only against MSW mock data:
  no API, no proxy, no guacd, no container.
- Protected branches, reviewed CI requirements, signed releases and immutable
  installer/update artifacts. Repository settings and deployments were untouched.
- DLP guarantees and README maturity claims require validation against actual
  workspace images; viewer controls alone are not a security boundary.

The prior numerical readiness scores were subjective, not measurements. An
empty legacy commit-status response or PR-only workflow query is not proof
that no push-triggered GitHub Actions run exists. No leaked CA private key was
found: the trust-policy issue concerned a public certificate.
