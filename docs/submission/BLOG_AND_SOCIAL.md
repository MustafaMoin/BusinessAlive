# Bonus: blog post and social post drafts
Edit them in your own voice before publishing. Both must be public and published before the deadline; paste the
URLs into the Devpost form.

## Blog (DEV Community, Medium or Hashnode) — must mention Kiroween 2026
**Title:** Building BusinessAlive with Kiro for Kiroween 2026: keeping bookings alive when systems die

1. **The problem.** A booking system outage turns customers away silently. I wanted something that keeps their
   requests instead of only reporting downtime.
2. **The rule that shaped everything.** In Kiro steering I wrote "never acknowledge before commit". It meant the API
   only answers "saved" after a single autocommit INSERT. Steering kept that rule in every session.
3. **Specs first.** Requirements → design → tasks in `.kiro/specs`. Tasks were checked only when tests proved them;
   when Kiro once reported "100% complete" without running code, we retracted it and added evidence for every row.
4. **Exactly once, proven.** Stable IDs, payload hashes, leases and fencing. Kiro ran a real primary process, killed
   it, restarted it, and caught a claim race and a timeout that could outlive its lease.
5. **A report anyone can verify.** A Postgres trigger chains the audit log with SHA-256; reports are signed with
   Ed25519. A browser round trip broke the signature (JavaScript prints 30.0 as 30), and a property test now guards it.
6. **Free hosting, Frankenstein-style.** Cloudflare Workers (web + cron), Vercel (API + worker tick), Supabase
   (Postgres). Kiro researched free-tier limits and we recorded the trade-off (3-minute detection) in an ADR.
7. **Hooks and sub-agents.** A secret scan on every save before going public; independent security, correctness and
   UX reviews.
8. **Try it:** https://businessalive.tech → Break it yourself. Code: https://github.com/MustafaMoin/BusinessAlive

## LinkedIn post — must start with the hashtag
#KiroweenHackathon26 I built BusinessAlive with Kiro: when a small business's booking system goes down, it keeps
taking customer requests, delivers each one exactly once when the system is back, and ends every outage with a signed
report anyone can verify.

What Kiro changed in how I work:
• Specs turned a big idea into checked-off tasks, and a task only counted as done when a test proved it.
• Steering rules ("never acknowledge before commit", "no fabricated completion") followed me into every session.
• Agent hooks scan for secrets on every save and run property tests when protocol code changes.
• Sub-agents reviewed security, correctness and UX independently.

Break it yourself (no sign-up): https://businessalive.tech
Code: https://github.com/MustafaMoin/BusinessAlive
#Kiro #AWS #BuildInPublic
