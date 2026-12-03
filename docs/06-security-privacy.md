# 06 · Security, privacy and risk controls

## Threat model and safeguards
| Threat | Control and test |
|---|---|
| Tenant ID manipulation (BOLA) | Every scoped query filters workspace from verified membership; deny foreign ID; test two tenants |
| Session theft / CSRF | HTTPS, HttpOnly Secure SameSite=Lax cookies, hashed opaque sessions, rotate on login, expiry/revocation, anti-CSRF token and origin checks on mutations; no tokens in localStorage |
| Public form spam / denial of service | Per IP/slug/key rate limits, bounded body 16KB, max field lengths, connection/time limits, quotas; CAPTCHA later after accessibility review |
| SSRF / arbitrary remote URL | P0 fixed adapter allowlist and no arbitrary URL; P1 verify ownership, DNS/IP validation including private/reserved IPv4/IPv6, redirect disabled, egress policy, DNS rebinding protection and review |
| Replay / duplicate / changed payload | Client idempotency key + payload hash; primary unique external intent ID; same key/different hash 409; signed/scoped internal credentials, TLS |
| Stale worker race | Lease token compare-and-set, expiry, stable downstream key; no stale ack overwrite |
| PII exposure | Minimize fields; no actual PII in public demo; no tokens, credentials or payload in logs; masked viewer metadata; encrypted transport; storage encryption/backup for production |
| Injection / XSS | Pydantic/Zod validation, parameterized queries, React escapes text, CSP, no unsafe HTML, CSV formula escaping |
| Credential leakage | `.env` ignored, secret injection, rotate, scoped keys, no public docs credentials except intentionally restricted demo accounts, secret scan before publish |
| AI prompt injection | Only redacted metrics passed, no tool authority or remote retrieval; treat output as untrusted text; output label, no state mutation |
| Unsafe demo controls | Demo-only environment flag plus role and workspace scope; no shell execution/production route; rate limited; reset isolated |
| Dependency vulnerabilities | lockfiles, dependency scans, license inventory, patch critical known issues before release |
| False acknowledgements | commit-first rule; 503 when storage unavailable; no “confirmed booking” language |
| Common-mode failure | Separate failure domains and credentials in production; explicit local limitations; tested recovery, never overstate guarantee |

## Data handling
Collect only name/email, request preference and optional bounded note, consent timestamp/notice version. Publicly expose no actual customer data. For synthetic demo, seed fake addresses under example.test. Viewer sees masked info; operator/owner access strictly scoped. Use operational purpose notice and retention schedule; P0 synthetic retention 30 days for receipts, queue records retained during demo; production propose configurable 30–90 days after final resolution, audit 12 months subject to lawful basis/customer contract. Never purge pending/unresolved records without explicit authorized export/disposition. Define backups and deletion propagation before launch. No card data, government ID, passwords in requests, sensitive health notes or actual medical records.

## Security release gates
P0: auth and role tests, tenant isolation, no external secrets in repo, TLS for hosted URL, rate limits, safe error handling, sanitized logs, no publicly accessible databases, demo fault scope. P1: external security review, vulnerability remediation, encryption at rest and key rotation, DPA/privacy policy adapted to jurisdictions, incident response plan, backups + restore drills, monitoring, abuse policy, consent/data deletion workflow. P2: enterprise SSO, granular audit controls, disaster recovery, formal compliance assessment as relevant. No SOC 2, ISO, PCI or GDPR compliance claims without independent validation.

## Incident response
Contain: disable compromised adapter relay, keep intake only if policy explicitly permits and customer is informed; P0 disabled blocks intake. Preserve evidence (redacted logs, timestamps, IDs), rotate affected credentials, assess scope, notify responsible owner, restore from tested clean state, reconcile IDs, document incident. Do not automatically modify actual third-party business state without authorization.
