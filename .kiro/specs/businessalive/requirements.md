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
