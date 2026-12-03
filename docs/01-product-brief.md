# 01 · Business requirements and product brief

## Product definition
BusinessAlive is a web-based continuity service for customer-facing businesses. If a connected primary system is unavailable, the independent intake endpoint still accepts eligible customer requests and later delivers them safely when the primary recovers. It is not a hosting replacement, a universal proxy, a backup-only tool, a payment processor, or a promise that all business functions remain online.

**Positioning:** Keep the requests. Restore the workflow. **Core value:** protect customer intent during outages, with an auditable recovery trail. Differentiate through durable independent intake, state-aware fallback UX and idempotent reconciliation in one workflow. Similar fallback and business continuity tools exist; novelty and paid adoption are hypotheses (see references).

## Personas and jobs
| Persona | Job to be done | Success indicator |
|---|---|---|
| Business owner | Keep prospective bookings/orders from disappearing | accepted intents accounted for |
| Operations manager | See outage, backlog, and unresolved requests | every pending request has status |
| Engineer/agency | Connect a supported service and test recovery | replay without duplicate effect |
| Support agent | Explain receipt and pending state to customer | track reference, no false promise |
| End customer | Submit a request even while primary is unavailable | clear receipt after durable commit |

Primary pilot: appointment-led businesses with a website, a controllable booking-request API, no requirement to commit real-time inventory or charge money during outage. Fictional Northline Studio is the judge demo. Secondary pilots: quote/inquiry sites and order requests (not guaranteed sales). Enterprise is a future target, not an onboarding claim.

## Product outcomes and boundaries
- Measure durable accepted requests, acknowledged deliveries, conflicts, oldest pending age, failure/recovery timestamps, and replay lag. Financial impact is optional business-entered estimate; do not label captured requests as earned revenue.
- P0 service target: no accepted request silently disappears in tested primary-only outages; never claim zero loss for simultaneous failure of continuity DB. Recover to one downstream effect per unique key only if adapter honors the contract.
- Explicitly distinguish customer receipt (request saved), downstream delivery (primary has recorded it), and actual business confirmation (out of P0). Always show pending confirmation for booking/order intent.
- Business connects only supported adapter. Existing site links or embeds the continuity intake endpoint ahead of an outage. It cannot magically recover requests from arbitrary third-party systems it does not control.

## Scope and priority
| Module | P0 hackathon | P1 commercial beta | P2 enterprise |
|---|---|---|---|
| Public site | landing, docs, one independent intake, opaque receipt | branded templates, multi-site, embedded widget | custom domains and controlled edge routing |
| Identity | seeded restricted demo users, owner/operator/viewer | self-service signup, invitations, reset, MFA | SSO/SCIM, granular policy |
| Workspace | one demo workspace visible; DB model supports tenant isolation | multiple businesses and locations | delegated agency management |
| Integration | first-party HTTP adapter to demo service | one vetted booking/CRM connector per adapter contract | connector SDK, partner ecosystem |
| Detection | worker probes, manual demo fault | external health providers, alerts | multi-region, redundancy |
| Intake | booking requests; shared inquiry/order schemas | selectable safe intent forms | configurable data residency and policies |
| Recovery | retry, conflict review, duplicate-safe primary writes | supported remediation/replay, exports | approval chains, disaster recovery exercises |
| Analytics | observed metrics and incident timeline | historical reporting and alerting | SLA reporting, exports, audit retention |
| AI | optional deterministic summary or read-only LLM | privacy-aware incident summaries | approved private model/tenant policies |
| Billing | no charges, plans only if labeled future | real billing after compliance/merchant approval | invoicing and contracts |

## Non-goals (P0)
No live payment/card handling, inventory reservations, actual appointment confirmation, arbitrary URL proxy, multi-provider failover guarantees, regulated patient information, autonomous destructive repair, or full enterprise compliance. No mobile native app. No guaranteed uptime, financial return, hackathon outcome or AI accuracy.

## Customer discovery before charging
Interview 10–15 businesses about outage frequency, current workarounds, integration access, missed request evidence, budget holder and willingness to pilot. Ask for real but redacted incidents. Compare existing failover solutions, hosted forms and manual workarounds; validate the exact feature gap. Pilot with synthetic data before real PII. Commercial launch requires security and integration signoff.
