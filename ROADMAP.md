# Roadmap

Deliberate future work and current design decisions.

## Deployment

- Add a multi-stage Dockerfile with cached dependencies, built assets and a
  non-root runtime user
- Add a `HEALTHCHECK` and a `/api/health` endpoint
- Simplify the Unraid guide so container starts do not run `npm ci` and
  `npm run build` every time

## Product

- A stats view for completions by year, platform split and rating distribution
- Per-playthrough ratings
- Search across notes
- Cover art
- A pick something from the backlog action
- Import and export, if needed again

## Design decisions

- GitHub `main` is authoritative. Uncommitted JSON can be discarded when an
  origin update is applied. This is intentional for this single-user setup.
- Records is single-user and does not manage multiple accounts.
- Date ranges render in stored form, such as `2025/2026`.
