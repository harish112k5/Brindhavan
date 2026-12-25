# Brindhavan

Complete membership-based property booking, resort management, and event booking platform built as a clean monorepo.

- **Website:** React, TypeScript, Vite, Tailwind CSS, React Router, Redux Toolkit, React Hook Form, Zod, Axios (`apps/web`)
- **Mobile App:** Flutter, Dart, Riverpod, GoRouter, Dio, Secure Storage (`apps/mobile`)
- **Backend API:** Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, JWT + refresh rotation, Argon2id, Swagger/OpenAPI (`apps/api`)
- **Shared Contracts:** Zod schemas, enums & DTO types (`packages/shared-contracts`)
- **Docs:** Requirements, workflows, architecture, ER diagram, permissions, API, testing, deployment (`docs/`)

> **Strict Separation Guarantee:** No investment features, roles, tables, APIs, or UI exist anywhere in this repository.

## Quick Start
See [docs/deployment.md](docs/deployment.md) for full setup, Docker Compose, migrations, dev seed credentials, backup/restore, and Android release instructions.

## Sample Development Seed Accounts (DO NOT USE IN PRODUCTION)
All seeded plans, rates, tax percentages, policies, and credentials in `apps/api/prisma/seed.ts` are clearly marked **SAMPLE** development data only.
