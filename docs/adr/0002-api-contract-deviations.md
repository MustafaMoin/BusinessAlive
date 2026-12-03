# ADR-0002: Deviations from contracts/openapi.yaml

Status: accepted (2026-12-03)

`python scripts/openapi_diff.py` generates the OpenAPI document from the running FastAPI app and compares it with
`contracts/openapi.yaml`. The output is in `docs/evidence-openapi-diff.md`. Current result: all 22 contract
operations exist, there are no extra operations, and **no contract field is missing**. The differences that remain
only add fields:

| Operation | Added fields | Reason |
|---|---|---|
| `POST /auth/login`, `GET /auth/session` | `email, workspace_name, workspace_slug, demo` | The UI needs display data without an extra call. |
| `GET /intents/{id}` | `last_error_code, review_reason` | Operators need the reason a request is held (FR-18). |
| `GET /incidents/{id}/export` | `generated_at, workspace, requests[], note` | The report needs the PII-free request rows (FR-19). `?format=csv` returns CSV with formula-injection guarding. |
| `GET /health/live`, `/health/ready` | `timestamp` | Diagnostic only. |

Other decisions:

| Area | Contract | Runtime | Reason |
|---|---|---|---|
| CSRF token | header `X-CSRF-Token` | the same header. The token is HMAC(SECRET_KEY, session token hash), recomputable for `/session` and never stored in plaintext | Needed by the SPA after a reload |
| Primary adapter port | `http://primary-demo:8001` | `:8081` | Matches compose and the frontend config |
| Primary demo routes | not specified | `GET /internal/v1/demo/{tenant}`, `POST /internal/v1/demo/{tenant}/fault` (bearer auth, `DEMO_MODE` only) | Lets the continuity API proxy demo controls server-side, so no secret reaches the browser |
| `drop_next_response` | "commit then drop response" | the primary commits, then answers HTTP 500 | Uvicorn cannot cut a socket on purpose. The worker treats 500 as transient and retries with the same ID, which tests the same property. |
