# 13 · Commercial extension design (P1/P2)

This is the forward development specification, not a promise of a universal integration or an enterprise SLA. Start only after P0 signoff and pilot feedback. Provider-specific mappings, legal obligations, final pricing and production infrastructure require approval and validation.

## Commercial user journeys
1. Owner signs up, verifies email, creates workspace, chooses supported integration, completes proof-of-control challenge, adds scoped secret through secure form, runs adapter contract suite, previews independent intake, sets branding/allowed fields, publishes intake URL and tests actual delivery. If any test fails, keep integration inactive and show actionable reason.
2. Owner invites operator/viewer, invitation is one-time and expiring, accepted membership scoped to workspace; removal revokes access immediately. Agency account can manage multiple workspaces, but each resource access requires explicit delegation. No implicit cross-client visibility.
3. Customer visits branded independent link; status banner reflects current health, booking/order intent never represented as confirmed until supported downstream confirmation is separately recorded. Consent and notice version saved. Tenant custom domain provisioned only after proof of control and TLS verification.
4. Operator receives outage alert, views affected integration, pending ages and attempts, reviews conflicts, requests approval for supported remediation, then sees actual final state. No new downstream ID on replay. For non-idempotent providers, manual verification before any replay.
5. Owner views plan/usage, upgrades through approved payment provider, receives invoice; signed billing events reconcile entitlements, duplicate events harmless, no stored card details. Cancel/renew behavior clear; already accepted intents remain deliverable even if plan ends. Explicit export/offboarding policy.

## Module specifications and extension data
| ID | P1 feature | Data / interface addition | Acceptance gate |
|---|---|---|---|
| P1-01 | Signup, email verify, reset and MFA | verification_tokens, reset_tokens, mfa_factors; expiring single-use hashed tokens | account takeover, enumeration, session rotation tests |
| P1-02 | Memberships/invitations and agencies | invitations, agency_delegations, scoped policies | invite expiry, revoke, cross-tenant deny |
| P1-03 | Adapter onboarding | adapter_versions, integration_capabilities, encrypted_secret_refs, verification_challenges | reject unsupported writes; validate idempotency, mapping and auth before enable |
| P1-04 | Brand/form builder | intake_templates, form_versions, field_schema, domain_bindings | immutable version per intent; safe schema/validation; domain verification |
| P1-05 | Notifications | notification_rules, outbox, delivery_log, consent prefs | one logical alert per event/rule; retries, opt-out, no leaked PII |
| P1-06 | Recovery controls | reconciliation_runs, remediation_proposals, approvals, linked_corrections | preview, role/approval, original ID preserved, audit, no silent overwrite |
| P1-07 | Usage and billing | plans, subscriptions, billing_events, usage_counters, entitlements | signature, duplicate/out-of-order events, cancel, limit behavior, no data loss |
| P1-08 | Report and export | report_jobs, signed short-lived export URLs, audit | role checks, expiry, redaction, CSV injection test |
| P1-09 | Data lifecycle | retention_policies, deletion_requests, export_requests, consent_records | owner authorization, unresolved records safeguarded, audit and backup handling |
| P1-10 | Support/status | status_incidents, support_requests, incident subscriptions | status independent of merchant; no PII on public status page |

Proposed versioned API families: `/api/v1/account/*`, `/workspaces/{id}/members`, `/invitations`, `/integrations`, `/integrations/{id}/verify`, `/forms`, `/domains`, `/notification-rules`, `/reconciliation`, `/approvals`, `/billing`, `/usage`, `/exports`, `/privacy`. Extend OpenAPI before implementing. All mutation operations authenticated/authorized; provider callbacks signed, deduplicated and verified. Never grant access based on client-submitted role or billing status.

## Connector contract beyond P0
Every adapter declares supported kinds, `supports_idempotency`, `supports_lookup_by_external_id`, accepted schema version, rate limits, retryable codes and whether a delivered request can be independently confirmed. Validate a sandbox call before activation. If provider cannot safely deduplicate writes, do not automatically replay after ambiguous commit; hold for manual review. Mapping versions immutable for queued records. Secret rotation must not break existing pending deliveries. Use allowlisted destinations and outbound security review. Actual booking/reservation/payment requires specialized contracts and reconciliation, not generic HTTP replay.

## P2 resilience architecture
Separate continuity ingress, compute, DB and queue failure domains; active/passive or active/active only with tested write ownership and deduplication across regions. Define per-tenant RPO/RTO and test failover, restore, network partitions, clock skew and disaster scenarios. Introduce durable event broker/outbox if load demands it; maintain idempotency keys and versioned schemas. Add SSO/SCIM, enterprise audit export, approved IP restrictions, key management and formal compliance review. Security assessment, capacity model, incident response and support staffing are launch gates.

## Decisions that require owner input before production
- Initial connector/provider and pilot industry; actual API permissions and supported write semantics.
- Cloud accounts, budget, failure-domain design, uptime/support expectations and data residency.
- Legal entity, jurisdiction, privacy/DPA/terms, retention policy, commercial license strategy and payment provider approval.
- Brand/domain/trademark availability; final pricing, support policy and customer validation.
- Whether AI summaries add enough value to justify model costs/privacy; core must work without AI.

Do not block P0 on these choices. Document them as open decisions, not invented facts. No enterprise customer onboarding until commercial release gates pass.
