# Project Context: Denimisia

## 1. System Overview
- **Repository**: `https://github.com/alissubra-dev/denimisia-main` (`master` branch)
- **Monorepo**: Turborepo + pnpm workspaces
- **Apps**:
  - `apps/web`: Next.js 16.2.0 (App Router), React 19, Tailwind v4 (`https://denimisia.online`, port `3000`)
  - `apps/admin`: Next.js 16.2.0, React 19, Tiptap (`https://admin.denimisia.online`, port `3002`)
  - `apps/api`: NestJS 11.x, Express 5, Prisma 5.22 (`https://api.denimisia.online`, port `3001`)
- **Shared Packages**:
  - `packages/database`: Prisma schema (`prisma/schema.prisma`), client generator, migration scripts
  - `packages/fit-engine`: 2D/3D denim fit engine & silhouette visualizer
  - `packages/ui`: Shared React component library
  - `packages/utils`: Helper functions, formatting, validators
  - `packages/types`: Shared TypeScript definitions

## 2. Infrastructure & Services
- **Database**: PostgreSQL (Supabase `osrmngoqdsmgbqrluare`, Singapore `ap-southeast-1`)
  - Transaction pooler: Port `6543` (pgbouncer) for API runtime
  - Session pooler: Port `5432` for Prisma migrations
- **Storage / CDN**: Cloudflare R2
- **Edge Cache**: Cloudflare Worker (`workers/api-cache`)
- **Logistics**: Pathao Courier Aladdin API v1
- **Email**: Resend (`noreply@denimisia.online`)

## 3. Workflow Conventions
- **Development**:
  - Root package manager: `pnpm`
  - Scripts: `pnpm dev` (starts turbo dev pipeline), `scripts/start-dev-local.ps1`
- **Deployments**:
  - Push to `origin/master` triggers Netlify (web + admin) & Render (api).
  - Quick commit & push: `push.bat "commit message"`
- **File Scope & Safety**:
  - Always touch only app-specific files unless updating shared contracts in `packages/*`.
  - Database schema changes require Prisma migration in `packages/database/prisma/migrations/`.
