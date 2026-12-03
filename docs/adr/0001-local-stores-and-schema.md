# ADR-0001: Continuity schema isolation and a separate primary store for local runs

Status: accepted (2026-12-03)

## Context
Docker is not available on the development machine, so `docker compose` (two Postgres containers) cannot be used
locally. The continuity store is a hosted Supabase Postgres instance that also holds unrelated, hand-made tables in
`public` from earlier experiments. The requirements demand that the primary system use a store independent from the
continuity store.

## Decision
1. All continuity tables live in a dedicated schema (`DB_SCHEMA`, default `ba`), created by the Alembic migration
   `0001_baseline` (a translation of `contracts/continuity.sql`). The engine sets `search_path` per connection.
   The old tables in `public` are left untouched.
2. The primary demo uses its own database URL (`PRIMARY_DATABASE_URL`). Locally it defaults to a SQLite file
   (`services/primary-demo/primary_demo.db`); in Docker it uses its own Postgres container. Its tables mirror
   `contracts/primary.sql` (`primary_requests`, `demo_faults`) through portable SQLAlchemy Core definitions.
3. Integration tests create a throwaway schema `ba_test_<random>`, run the real migration, and drop it afterwards.
   They start a real primary-demo process and kill it to simulate an outage.

## Consequences
- Continuity and primary never share a store, so a primary outage cannot affect intake.
- Locally both run on one laptop, so this is not failure-domain separation for hosting. Real separation needs separately
  hosted resources (docs/08).
- SQLite is only for the synthetic demo primary. It is not a production recommendation.
