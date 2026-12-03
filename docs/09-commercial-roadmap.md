# 09 · Commercial platform roadmap and business model

## P1 beta — build after hackathon verification
| Module | Requirements / acceptance gate |
|---|---|
| SaaS identity | Signup, email verification, password reset, workspace invitations, MFA, roles, per-tenant quotas; lifecycle and isolation tests |
| Onboarding | Guided integration wizard, ownership verification, sample payload, test delivery, enable only after successful contract test |
| Connector SDK | Adapter capabilities (idempotency/read-by-ID/rate limit), schema mapping, secret rotation, retries, versioned contracts; unsupported non-idempotent operations manual-only |
| Request forms | Branded intake templates, controlled service fields, inquiry and order requests, translations, legal notices; no actual stock/slot confirmation until supported |
| Routing | Embed/link/custom domain, controlled edge fallback if authorized; verify DNS/TLS and failure domains; no arbitrary proxy |
| Reconciliation | Read-by-ID, safe replay, manual resolution, export, operator approvals; all changes auditable; never silently duplicate charge/reservation |
| Notifications | Tenant-configured email/webhook alerts, consent and delivery retries; outbox and idempotency for side effects |
| Analytics | Real outage history, capture/delivery rate, recovery lag, export; financial estimate inputs separate from realized revenue |
| Billing | Provider after merchant approval, signed webhook idempotency, plan limits, cancel/renew, invoices, entitlement reconciliation; no card data stored |
| Privacy | Tenant retention controls, deletion/export, data processing terms, encryption/backup, security review and breach process |
| Agency | Multiple workspaces, delegated client access, client-branded reports, least privilege |
| Support | Help center, incident status page, escalation, feedback, documented limits |

## P2 enterprise
SSO/SCIM, granular service accounts and approval policy, high-availability independent gateways, replicated storage and tested failover, multi-region routing, tenant data residency, external audit export, disaster recovery exercises, integration marketplace, contractual SLA based on measured performance, legal/security assessments. Real-time stock and confirmed booking only with reservation contracts and conflict handling. Real payments only through vetted payment provider with independent idempotency and legal approval; never store PAN. Each connector must pass failure-mode tests before production.

## Pricing hypotheses (USD, not verified demand)
Starter $19/month: one supported business integration and bounded usage. Growth $59/month: multiple workflows, alerts and reports. Agency $149/month: multi-workspace management and higher limits. Enterprise quote after reliability and support capability. No prices are finalized; free trial/sandbox for pilots. Meter accepted requests, integrations and retention with transparent limits. Never drop an already accepted request due to quota. When quota reached, show clear behavior, notify owner and decline new capture safely if necessary.

## Validation plan and GTM
Target agencies and service businesses using a controllable booking endpoint; avoid giant enterprise promises at launch. Conduct discovery, demonstrate a real outage, offer limited paid pilot with consent. Measure integration time, actual downtime incidents, requests captured and delivered, customer effort, support cost, churn and conversion. Compare hosted backup form, existing failover products, and manual response. Validate willingness to pay before building broad connectors. Commercial advantage is durable operation, not AI intelligence; optional LLM summaries must not be primary selling point. Do not promise market uniqueness, guaranteed loss prevention or acquisition.
