# Security checks and EC2 deployment

## Validate locally

Use Node 24 (`nvm use`; version is pinned in `.nvmrc`) and run from the repository root:

```bash
npm ci
npm test
npm run lint:website
npm run lint:booking
npm audit --audit-level=high
npm run build:website
# Requires the booking env values described in apps/booking/.env.example:
npm run build:booking
```

`npm test` covers payment authorization, server-owned totals/currency, outstanding PayHere balances, callback signatures/merchant/amount/currency, duplicate and delayed callbacks, chargebacks, cancelled reservations, the read-only return page, deployment backup/checksum/rollback behavior (using a stub Docker executable), and the actual security gate's rejection of missing/failed/skipped/cancelled prerequisites. It requires `jq`, which is included on the CI runner.

`npm run test:integration` additionally requires a migrated, disposable PostgreSQL database named with the `_ci` suffix and `TEST_DATABASE_URL`; CI provisions it and tests concurrent callbacks, transaction rollback and chargebacks using real database connections. The booking build fetches Google Fonts. Docker builds and container smoke tests require a functioning Docker daemon. Never point CI tests at production data. The CI stack migrates an empty, disposable database and does not seed demo staff credentials.

## Required GitHub setup

Merge these files into the default branch before expecting scheduled checks, Dependabot or manual deployments to appear. No production credentials are required for pull requests, including Dependabot PRs.

1. In **Settings → Code security**, enable the dependency graph, Dependabot alerts and Dependabot security updates. `.github/dependabot.yml` schedules daily npm updates against the single root workspace lockfile, plus weekly Actions, Dockerfile and Compose updates. Routine updates wait seven days after release; security updates bypass this cooldown. Review major upgrades separately. Bots propose changes; they do not merge automatically.
2. In the `main` ruleset, require pull requests and **Security gate** from GitHub Actions, require the branch to be current (or use the merge queue), and restrict bypasses. The workflow runs without path filters and supports `merge_group`. Workflow files alone cannot enforce branch protection.
3. Create the **production** environment with required reviewers and deployment branches restricted to `main`. Add environment variables `EC2_HOST`, `EC2_USER`; add environment secrets `EC2_SSH_KEY`, `EC2_KNOWN_HOSTS`. Obtain the host public key fingerprint through your trusted EC2 provisioning channel; do not blindly trust `ssh-keyscan` output. Do not put application secrets in GitHub PR jobs.
4. Restrict workflow edits and production approvals to maintainers. Configure CODEOWNERS with actual eligible team names if your organization uses required code-owner reviews.
5. Existing Vercel auto-deploys are independent of this Docker gate. Disable or separately protect that publishing path if EC2 becomes production. This change does not alter the separate live booking application.

## What the Security workflow enforces

- npm's live advisory service scans the complete committed workspace lockfile, including development/build dependencies. High/Critical findings and audit errors block the gate; no `--omit=dev` or `--force` remediation.
- Gitleaks 8.30.1 scans all fetched history and current files with redacted reports. A synthetic deleted-token drill verifies history detection and output redaction. `.gitleaks.toml` only exempts three exact `replace_me...` template strings verified in old example files; it does not exempt paths or actual secrets.
- Semgrep CE runs JavaScript, OWASP, Docker and GitHub Actions rules. The scanner image is digest-pinned; community rule packs are live inputs. Rule-download errors, partial parsing and findings fail the job. The nginx host-map source has one rule-specific annotation: all emitted hosts are literal allowlist values and the empty default is rejected; unvalidated host forwarding is not suppressed elsewhere.
- Node 24 locked installs, unit and PostgreSQL transaction tests, lint, both production builds and actionlint 1.7.12 validate code and workflows.
- Trivy 0.77.0 downloads its advisory database and checks booking dependency/builder/runtime stages, website builder/runtime, the gosu compiler stage, PostgreSQL and the gateway. High/Critical findings, including unfixed findings, block deployment. OS package repositories and scanner advisory feeds are moving inputs. Scanner download/checksum/database errors block release.
- A complete Docker stack smoke test checks `/`, `/book`, `/login`, the public API, and the anonymous staff API boundary.
- **Security gate** always evaluates all five prerequisite jobs. Missing, failed, cancelled or skipped prerequisites cannot pass. Reports are retained as Actions artifacts. Jobs have read-only repository permissions, time limits and no production secrets. Actions use verified full commit pins; scanner archives use verified SHA-256 checksums.

Scanner versions/checksums in `scripts/ci/install-scanner.sh`, Semgrep's digest and `.nvmrc` need maintained upgrades in addition to bot PRs. Never suppress a failing finding simply to deploy; investigate and patch its owner.

## Dependency remediation (2026-12-28)

Prisma 7.10.1 pins vulnerable tooling dependencies. Root overrides narrowly replace:

| Owner | Previous | Patched | Advisory |
| --- | --- | --- | --- |
| `@prisma/config` → `effect` | 3.20.0 | 3.22.1 | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) |
| `prisma` → `mysql2` | 3.24.4 | 3.25.0 | [GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9) |

Both patches retain the existing major/API family. Prisma's latest stable 7.x was 7.10.1 when checked. Keep the client, adapter and CLI aligned; remove each override once a compatible Prisma release resolves a patched version itself. `mysql2` is tooling here even though application storage uses PostgreSQL; tooling remains in scan scope. A clean `npm ci` and live audit after patching reported zero known vulnerabilities. This is advisory evidence at check time, not a security guarantee. The booking linter currently uses the existing deprecated ESLint 9 line; plan its ESLint 10 migration with a compatible Next configuration separately.

## Payment behavior

Only authenticated callers with `bookings:write` may record manual receipts. Public manual requests are limited to Pay Later with zero received funds. Online Full/Partial payments use PayHere. Prices/discounts come from server records; client `full_payment_price`, full-payment `paidAmount`, currency and order references cannot override them. Session counts and IDs must be positive integers. All catalog prices remain USD; no currency conversion is implied.

PayHere reservations remain PENDING with the full outstanding balance until an authenticated gateway callback is verified against the configured merchant, stored order, amount and currency. Partial gateway charges reduce the balance only after success. Callback writes are atomic and serialized by a PostgreSQL row lock; duplicates and stale status events cannot undo success. Chargebacks are terminal. A callback never resurrects a cancelled reservation; a late successful payment for a cancelled reservation needs staff reconciliation/refund rather than silently reallocating seats.

The result page reads persisted status and never updates financial records from URL parameters. Booking-received email reports zero paid while PayHere is pending. Customer booking payloads are no longer logged. External PostgreSQL TLS verifies certificates; configure the trusted CA through `NODE_EXTRA_CA_CERTS` if the provider requires it instead of disabling verification.

Follow the [PayHere Checkout API](https://support.payhere.lk/api-%26-mobile-sdk/checkout-api) when configuring merchant/domain credentials and HTTPS callback URLs. Localhost cannot receive real gateway notifications. Test sandbox success, cancellation and delayed callbacks with a public HTTPS staging URL before accepting live payments. New code does not repair already forged historical payments; reconcile existing records against PayHere's authoritative transaction history before merging/deploying.

## Prepare EC2 once

Use a Linux **x86_64** host (matching `ubuntu-24.04` builds) with Docker Engine and Compose v2 supporting `up --wait` and `config --no-env-resolution`. Provision a dedicated deploy account with SSH public-key access, permission to run Docker, and write access to `/opt/tcte`. Docker access is privileged: keep this account and key dedicated to deployments.

Create `/opt/tcte/releases` and `/opt/tcte/backups`; store secrets in `/opt/tcte/.env.production` with mode 600 owned by the deploy account. Start from `.env.docker.example`, replacing every placeholder and enabling only live/sandbox settings appropriate to the environment. Use an alphanumeric database password or percent-encode reserved URL characters because the connection URL interpolates this value. Set `ALLOW_SEED=false`; the production Compose file enforces this too. Configure SMTP if booking emails are needed. Do not upload a database dump or `.env.production` in a release artifact.

The production file publishes **only** the gateway on `127.0.0.1:8080` by default. The gateway allows localhost and `theceylonteaexperience.com` (with/without `www`); add your actual staging/production domain to its host map before deploying. Put host nginx/Caddy with a trusted HTTPS certificate in front, proxying your domain to that address. Keep PostgreSQL and booking ports private. If you intentionally place the gateway behind an external load balancer, configure `GATEWAY_BIND`/`HOST_PORT`, trusted forwarded-protocol handling and security-group rules for that architecture. Do not accept real payments over plain HTTP. Allow SSH only from your deployment network; GitHub-hosted runner egress must be reachable or use a controlled runner/network path.

`TCTE_PG_VOLUME` defaults to `tcte_tcte_pg_data`, preserving the existing Compose project's volume. Before the first adoption, verify the actual volume, database credentials and existing migration baseline. Do not create an empty replacement volume for production by mistake. Take and verify an independent off-host backup before first deployment. Retain/encrypt/replicate backups according to your policy; this workflow does not configure off-host backup storage.

## Deploy and recover

After merge and environment setup, run **Actions → Deploy EC2 → Run workflow → main**. The manual workflow validates the exact selected commit again, including security and smoke tests. It promotes those same scanned images, not a second build. The protected job refuses a commit that is no longer current `main`, a mismatched revision or validation over 24 hours old. Artifact download is scoped to the same run, and checksums are verified before transfer and again on EC2. Environment approval does not bypass validation.

A release is copied to `/opt/tcte/releases/<sha>-<run>-<attempt>`. The remote script loads the images, starts/checks PostgreSQL, takes a database backup, applies migrations through the booking entrypoint, waits for health checks and updates `/opt/tcte/current` only after success. Releases are serialized by Actions and a host lock. Existing PostgreSQL data stays in its named volume. TLS/domain routing is a provisioning prerequisite, not something the container health check proves.

On health-check failure the script attempts the previous application release and leaves the failed deployment red. It never automatically restores the database: migrations must be backward-compatible for an application rollback. Inspect migration failures before retrying. If a database restore is required, stop writers and use the verified backup through the database recovery procedure.

To roll back a successful application release manually on EC2, inspect `/opt/tcte/previous`, then run `cd /opt/tcte/previous && bash deploy.sh rollback`. This still takes a new backup and checks health; do not use it across incompatible schema changes. Keep old image/release directories until rollback and retention policy allow cleanup. Never prune the database volume. Application rollback does not reverse PayHere transactions.

## Verification limits

Local checks do not prove hosted Actions or deployment succeeded. Docker socket access is required for local image/scanner/smoke verification. Production activation additionally requires the GitHub settings, host, secrets, TLS, network access and reviewed migration baseline above. No production deployment or PR merge is performed by adding these files.


## Local evidence for this change (2026-12-28)

- Clean Node 24 locked install completed. Resolved `effect@3.22.1` and `mysql2@3.25.0` were verified with `npm ls`; live npm audit reported zero findings across severities.
- 20 automated tests passed, including actual booking-route requests with mocked infrastructure, callback policy regressions, the workflow gate and deployment-script failure drills with a stub Docker command.
- Both workspace lint commands passed (booking retains 34 existing warnings). actionlint and production Compose configuration validation passed.
- Marketing production build passed. Booking production build passed in supported webpack mode; the default Turbopack build was blocked by this environment's prohibition on binding a port. No build flags were weakened in CI.
- Semgrep 1.190.0 (matching the pinned container version) completed the configured rule packs with strict parsing: zero findings and zero scan errors.
- Gitleaks full history scan passed after exact template-placeholder exceptions; the deleted synthetic-token/redaction drill passed.
- Container builds/scans and Docker stack smoke tests were not executed locally because the Docker socket is unavailable. A local Trivy advisory database download exhausted available disk space; task-created caches were removed, and no clean Trivy result is claimed. The new PostgreSQL transaction integration suite could not run here because even temporary Unix socket creation is prohibited; CI provisions PostgreSQL and requires it.
- Hosted workflow results, protected environment/ruleset settings, live PayHere sandbox testing and EC2 deployment remain to be verified after push and owner-side setup. No push, merge or production deployment was performed.


## PR findings table and workflow repair

Each Security run now writes a **Security scan findings** table to the run summary, including the source commit, run link, tool status and finding counts. Container findings are collected for all eight images/stages, with a failing exit retained if any scanner fails or detects High/Critical issues. Incomplete reports never display as clean.

The **Security findings comment** workflow updates one `github-actions[bot]` comment per open PR. It runs on `workflow_run` from the protected default branch, checks out its own immutable trusted workflow revision, verifies the source run/attempt and current PR head, and reads only bounded JSON artifacts from that run. It does not execute or check out PR code with a write token. Secret report fields and diagnostic messages are never copied into comments; artifact redirects do not receive GitHub credentials. Python regression tests cover missing/error reports, redaction, unsafe ZIP entries and false clean results.

GitHub only registers `workflow_run` listeners on the default branch. This comment publisher therefore requires a reviewed merge to `main` before it can publish automatically, including for fork PRs. Until then the run summary is available, and a maintainer can share its findings in the PR. No write token or production secret is granted to the PR scan jobs.

Run `python3 scripts/ci/security-report.test.py` to test the reporter and run actionlint with ShellCheck available. The initial hosted workflow passed Node tests, PostgreSQL transaction tests, lint, both production builds, npm audit, Gitleaks and Semgrep. Its workflow lint failure was SC2029 in the SSH deployment commands; those commands now use a literal remote script with a validated positional directory argument, and pass actionlint with ShellCheck 0.12.0 enabled.

The original container report also found real High/Critical issues in Debian 12 packages and npm's bundled `tar`/`promzard` under `/usr/local/lib/node_modules/npm`. Those are separate from the clean application lockfile. The gate remains blocking: no ignore-unfixed flag, severity increase or advisory suppression was added. Debian's tracker marks several current stable-branch findings unpatched (for example CVE-2026-91094 and CVE-2026-146838), and the inspected npm 12.2.3 manifest still depends on tar 7.x. The Node build and booking images therefore use the digest-pinned Node 24 Alpine base, apply `apk upgrade`, and remove the bundled npm CLI after install or build. Runtime migrations call the installed Prisma binary directly.

Primary references: [Debian dpkg status](https://security-tracker.debian.org/tracker/CVE-2026-91094), [Debian glibc status](https://security-tracker.debian.org/tracker/CVE-2026-146838), [npm CLI manifest](https://github.com/npm/cli/blob/latest/package.json).


## Container remediation

The website and gateway now share a patched nginx stage. Alpine's BusyBox family is upgraded to at least `1.37.0-r35`, covering the reported BusyBox advisories while retaining Alpine 3.24 and the existing nginx version. The gateway is built, scanned and promoted as `tcte-gateway:<revision>` instead of deploying the unpatched upstream image directly.

The PostgreSQL image stays on PostgreSQL 17 and moves to the official Alpine base, then runs `apk upgrade`. A Debian volume should be dumped and restored before this image is used, because musl and glibc collations differ. Its `gosu` 1.20 helper is rebuilt from upstream commit `29b939aa5bd4dc588af765b8248f6e39150d2565` with Go 1.27.5; the official Alpine binary was built with Go 1.24.6 and contributed standard-library advisories. The source archive is SHA-256 pinned, upstream module checksums are verified, CGO is disabled as in upstream builds, and binary version/user-switch checks run during the Docker build. The compiler stage is also vulnerability-scanned.

All four runtime images (booking, website, PostgreSQL and gateway) are saved into the verified release archive and promoted unchanged. The temporary full-stack smoke test runs even when advisory scans fail, so patched PostgreSQL initialization, migrations, routing and application health can be tested independently. Failed scans still fail the container job and the security gate; production promotion remains blocked.

Dependabot monitors the PostgreSQL and Node Dockerfile base images. The gosu source commit/archive checksum requires review when upstream releases change. The container gate still fails on any remaining High or Critical finding.

Vendor evidence: [Alpine 3.24 security database](https://secdb.alpinelinux.org/v3.24/main.json), [Alpine 3.25 security database](https://secdb.alpinelinux.org/v3.25/main.json), [gosu 1.20 source](https://github.com/tianon/gosu/tree/29b939aa5bd4dc588af765b8248f6e39150d2565), [Go downloads and checksums](https://go.dev/dl/).
