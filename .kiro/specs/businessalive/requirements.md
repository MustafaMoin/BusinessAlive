# Requirements — BusinessAlive P0

Full SRS: `docs/02-requirements.md`; these core EARS-style criteria are the Kiro implementation entry point. Review and refine in Kiro before implementation.

## Requirement 1: durable intake (FR-06–09)
- WHEN a valid request arrives at an enabled integration THEN the system SHALL commit the intent to the independent continuity store before returning receipt.
- WHEN the same client key and normalized payload are submitted concurrently THEN the system SHALL return the same intent and usable receipt.
- WHEN the same key is submitted with different normalized payload THEN the system SHALL return conflict without mutation.
- WHEN the continuity store is unavailable THEN the system SHALL NOT acknowledge acceptance.
- WHEN a receipt is looked up THEN the system SHALL expose only safe status and timestamps.

## Requirement 2: health and recovery (FR-05/10–14/18)
- WHEN three consecutive probes fail THEN the integration SHALL enter OFFLINE and open one incident.
- WHILE primary is offline THEN eligible requests SHALL remain durable and pending without exhausting retries.
- WHEN three consecutive probes succeed after offline THEN the integration SHALL enter RECOVERING and resume eligible delivery.
- WHEN the primary commits but response is lost THEN the system SHALL retry using the same intent ID; the primary SHALL return the original stable ID without a new record.
- WHEN a lease expires THEN another worker SHALL be able to reclaim work; stale workers SHALL NOT overwrite newer state.
- WHEN permanent conflict occurs THEN the system SHALL hold the original request for review and record the reason.
- WHEN cutoff backlog is accounted for and health is stable THEN the incident SHALL close with explicit reviewed count.

## Requirement 3: secure operations (FR-02–04/16–19)
- WHEN a user accesses a resource THEN the server SHALL verify tenant membership and action role.
- WHEN an authorized operator retries or reviews THEN the system SHALL append an audit record and preserve intent identity.
- WHERE demo controls are enabled THEN the system SHALL isolate them to synthetic scoped tenants; otherwise reject.

## Requirement 4: coherent user experience (FR-01/07/13/15/20–22)
- WHEN a customer receives a durable receipt THEN copy SHALL state request received, not confirmed booking.
- WHEN a dashboard loads THEN metrics SHALL reflect stored records and actual time range, with empty/error/stale states.
- WHEN accessed by keyboard or narrow screen THEN all core actions SHALL remain accessible.
- IF optional AI is unavailable THEN core operations SHALL remain deterministic and usable.
- WHEN implementation is submitted THEN working source, real test evidence, meaningful Kiro usage and setup SHALL be documented.

## Requirement 5: verifiable continuity (ADR-0003)
- WHEN an incident closes THEN an owner or operator SHALL be able to generate a report measured from stored records and signed with Ed25519.
- WHEN anyone submits a report to the public verifier THEN the system SHALL say whether the signature is valid, the report is on record and its audit-chain head exists; any changed value SHALL fail.
- WHEN an audit event is written THEN it SHALL be linked into a per-workspace hash chain, and updates or deletes SHALL be rejected.
- IF the primary adapter cannot be queried by ID THEN primary-side checks SHALL be reported as not verifiable, never as passed.
- WHEN a visitor starts a sandbox THEN it SHALL be isolated from other tenants, rate limited, and unusable after it expires.
- WHEN impact is shown THEN it SHALL use the owner's entered average and be labelled an estimate.
- WHERE email alerts are not configured or the workspace is a sandbox THEN no email SHALL be sent.

## Requirement 6: real accounts and connections (ADR-0005)
- WHEN a business signs up THEN the system SHALL create a non-demo workspace with an owner, a live request form and an inbox-only connection, and SHALL refuse an email that already has an account.
- WHEN an owner connects a webhook THEN the address SHALL be https on port 443 or 8443 and resolve only to public addresses, checked again before every request; redirects SHALL NOT be followed.
- WHEN a request is relayed to a webhook THEN it SHALL carry an HMAC-SHA256 signature and the request ID as Idempotency-Key, and a 2xx reply SHALL be the only success.
- WHEN an owner invites a teammate THEN the link SHALL be single use, expire after 7 days, and only its hash SHALL be stored.
- WHEN a member is removed or changes their password THEN their other sessions SHALL end.
