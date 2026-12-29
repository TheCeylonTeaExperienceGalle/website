# The Ceylon Tea Experience — website monorepo

Marketing site (Vite) and booking engine (Next.js) in one repo, with a Docker Compose stack for local/EC2 deploys.

## Layout

```text
apps/
  website/     Vite + React marketing SPA (+ blog MPA)
  booking/     Next.js booking engine (Prisma, PayHere, staff dashboard)
infra/
  docker/      Website nginx image + gateway config
  dumps/       Local DB dumps (gitignored)
docker-compose.yml
package.json   npm workspaces root
```

## Local development

```bash
npm install
npm run dev:website   # http://localhost:5173
npm run dev:booking   # http://localhost:3000
```

Env files (not committed):

| File | Purpose |
|------|---------|
| `apps/website/.env.local` | Vite `VITE_BOOKING_URL`, GA4 report vars |
| `apps/booking/.env.local` | Prisma/DB, JWT, PayHere for Next |
| `.env.docker` | Full Docker Compose stack secrets |

For booking against Compose Postgres:

```bash
cp .env.docker.example .env.docker   # first time
docker compose --env-file .env.docker up -d postgres
cp apps/booking/.env.example apps/booking/.env.local
# edit JWT / secrets, keep DATABASE_URL on 127.0.0.1:5432
npm run dev:booking
```

Staff seed (empty DB only): set `ALLOW_SEED=true` then restart booking / run `npx prisma db seed` in `apps/booking`. Default demo login is created by the seed script.

## Docker (local or EC2)

One command from the repo root:

```bash
cp .env.docker.example .env.docker
# edit secrets in .env.docker
npm run docker:up
# or: docker compose --env-file .env.docker up -d --build
```

| URL | Service |
|-----|---------|
| `/` | Marketing site |
| `/book` | Booking flow |
| `/login` | Staff login |

Stop: `npm run docker:down`

## Vercel (marketing)

Set the Vercel project **Root Directory** to `apps/website`. Leaving it at `.` will break production deploys after this layout change.

The separate live booking Vercel app is unchanged and out of scope for this repo’s Docker path.

## Scripts

| Script | What it does |
|--------|----------------|
| `npm run build:website` / `build:booking` | Production builds |
| `npm run docker:up` / `docker:down` | Compose stack |
| `npm run report:monthly -w ceylon-experience` | GA4 email report |

## Security and production deployment

Use Node 24 (`nvm use`) and `npm ci` at the root. Run `npm test` for payment and CI gate regressions. Daily dependency audits, Dependabot, secret scanning, SAST, container scans, both app builds and stack smoke tests are configured in `.github/workflows/security.yml`.

The manual **Deploy EC2** workflow promotes the exact scanned Docker images to a protected production environment. See [security and deployment setup](docs/security-and-deployment.md) for required GitHub/EC2 settings, payment changes, dependency patches, HTTPS, backups and rollback.
