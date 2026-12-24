# LeadSathi: paid pilot readiness

Reviewed against the repository on 18 December 2026. `PROJECT_ANALYSIS.md` is a historical baseline; use this document and the current code for release decisions. This review does not certify a live deployment or connected provider account.

## Local checks on 23 December 2026

The isolated PostgreSQL suite added 10,000 conversations and 10,000 messages. It checked page 400, archived message search, phone matching, unread totals, overdue follow-ups and 12 concurrent requests across Inbox, Home and CRM. CRM tests simulated a transient failure, a terminal failure, owner retry and successful delivery. The Nivaas receiver test requires the separate Nivaas source tree.

A fresh local custom-format backup restored into a disposable database. All 24 public table row counts matched, including three migration entries. The restored database was removed after verification. Production restore, encrypted off-host retention and real provider delivery remain unverified.

## CRM connector expansion

The follow-up release adds a common connector registry, direct HubSpot contact adapter, custom JSON API adapter, Nivaas-compatible and generic automation webhooks, field mapping/preview, encrypted authentication, duplicate rules, read-only tests and optional signed return callbacks. Closed/opted-out CRM stages stop automation; signed catalog pushes supply snapshot knowledge. Setup and precise capability limits are in [CRM_CONNECTORS.md](CRM_CONNECTORS.md). Zoho and Google Sheets use automation workflows; they are not native OAuth integrations.

The connector layer is present in the current code. Run `npm run db:migrate` against the intended database after a backup when deploying schema changes. SQL migrations in `server/db/migrations/` have version and checksum tracking; `schema.sql` remains a reference for isolated tests. Live external credentials and account behavior remain unverified.

## Implemented locally

- Restored backend startup, guarded async Express handlers, fixed Zod errors, atomic signup and phone preservation.
- Fixed localhost API routing. Added owner-only configuration/channel changes and database-backed membership checks, so removed staff tokens no longer grant API access.
- Removed the hard-coded test contact name. Extracted names/phones update the contact before CRM sync.
- Added a PostgreSQL CRM outbox: persistent jobs, six attempts with backoff, terminal failures, owner retry API, latest lead snapshots, configuration-change cancellation, and delivery history. Both new leads and subsequent qualification/visit updates enqueue syncs when a phone is present.
- Added HTTPS/public-network validation, DNS address pinning, no redirects, ten-second delivery deadlines, and per-event idempotency headers. Secrets/target URLs are not returned in delivery history.
- Added durable Meta inbound storage before HTTP acknowledgement, retry processing and message deduplication. Successfully handled raw payloads are cleared from the jobs table.
- Serialized AI work per conversation, bounded generation concurrency, checked takeover versions and newer messages before sending, and activated guarded follow-ups.
- Added sent/failed/provider status persistence and WhatsApp delivery receipt handling. Website replies say available; simulated replies say local. Missing/disconnected real channels no longer pretend a send succeeded.
- Replaced scripted production fallback with a safe owner handoff. Provider calls have deadlines and structured output validation; arbitrary malformed output is not sent to customers.
- Blocked lead-form free-form WhatsApp AI messages before customer response; initial approved template remains the supported entry point.
- Added CRM delivery/retry/manual-send controls, Nivaas CRM label, setup checklist, realistic AI configuration labels, industry-specific test prompts and message delivery labels. Removed fabricated metric comparisons. Unimplemented email/daily-summary controls are hidden with an availability note.
- Website disconnect/reconnect now works. Widget polling uses server message IDs to avoid timestamp precision loss, restores history, shows send/load failures and uses cryptographic visitor IDs for new visitors.
- Patched the adjacent local Nivaas receiver to correct placeholder/same-source names and create one future visit scheduled pending confirmation. Assignment occurs before visit creation. Existing confirmed/scheduled visits are preserved. A portable patch is in integrations/nivaas-bridge.patch.
- Added mapped CSV lead import/export, Positive Customers, a media catalog with stock and sharing rules, team invitations/role checks/payroll, and call logging with optional Twilio owner-first calling. These paths have local tests; real provider behavior still needs acceptance testing.
- Current channel/connector writes encrypt tokens or credentials at rest. The public widget and webhook routes have rate limiting. Production still requires HTTPS and stable encryption keys.
- Added GitHub CI for migrations, server/client tests, build, and a PostgreSQL backup/restore drill. A terminal-job alert worker checks inbound, intent, CRM and in-memory AI failures every minute and logs local failures when no webhook is configured.
- Added owner-only customer JSON export/deletion and configurable customer, audit and failed-webhook retention. Access scope and remaining external-data limits are in [PRIVACY_CONTROLS.md](PRIVACY_CONTROLS.md).
- Added channel token health checks, expiry and permission failure status, recent failed message reasons, and owner replay for tenant-scoped failed inbound jobs. See [CHANNEL_OPERATIONS.md](CHANNEL_OPERATIONS.md).
- Added round-robin assignment for new inbound and CSV leads, human follow-up ownership with overdue dashboard reminders, and conversion reporting by channel/campaign. See [LEAD_WORKFLOW.md](LEAD_WORKFLOW.md).

## Verification

On 18 December 2026, `cd server; npm test` reported **51 passed, 1 skipped, 0 failed**. The skipped test is the adjacent Nivaas receiver check; that receiver was not verified by this run. Server integration tests use random, isolated PostgreSQL schemas and remove them afterward. No live AI, Meta, Twilio, CRM or email request is sent; provider behavior is simulated.

Coverage includes startup/readiness, cookie authentication, signup verification, reset token expiry and replay protection, session revocation, browser origin checks, role boundaries, CSV import/export, lead and positive-customer search and cursor paging beyond 1,000 leads, positive intent detection, media/catalog selection and delivery logic, team/payroll access, calling flows, CRM retry/failure persistence, AI takeover, durable inbound retries and owner replay, channel token/permission diagnostics, terminal-job alert deduplication, widget behavior, and failed-send persistence. These are local checks, not a load or live delivery certification.

`cd client; npm test` reported **4 passed, 0 failed** for CSV parsing/mapping. `cd client; npm run build` passed. Browser visual/accessibility testing and actual provider delivery are not certified by these checks.

The checks above did not deploy or modify a live site. They do not establish whether any deployed database has the current schema; verify the target environment during rollout.

## Deploy this release

1. Back up the production database with `npm run db:backup`, copy the archive to encrypted off-host storage, and run `npm run db:restore-drill -- /path/to/backup.dump` against an explicitly configured empty `RESTORE_DRILL_DATABASE_URL`. The local drill restored 1 business, 6 conversations, 27 messages and the migration ledger into a separate disposable database on 18 December 2026. Preserve environment/encryption keys. Do not run db:seed against production.
2. Deploy the LeadSathi source. In server/, run `npm ci`, then `npm run db:migrate` against the intended database before starting workers. Run the command a second time to confirm it reports current; never edit an applied migration file.
3. Production requires NODE_ENV=production, DATABASE_URL, a random JWT_SECRET of at least 32 characters, HTTPS PUBLIC_URL/CLIENT_URL, and a valid provider/model configuration. Keep ENCRYPTION_KEY stable; existing installations may have encrypted tokens derived from JWT_SECRET, so do not change encryption derivation without migrating those tokens. Configure `RESEND_API_KEY` and a verified `EMAIL_FROM` address before allowing new signups or team invitations.
4. Configure Meta App ID/Secret, Embedded Signup configuration and approved lead template for the actual business. Without App Secret webhook signatures fail closed. Check callback subscriptions and permissions in the actual Meta account. The code defaults to Graph API `v21.0`; [Meta lists its expiration as 21 January 2027](https://developers.facebook.com/docs/graph-api/changelog/versions), so schedule and test an upgrade before then.
5. Build the frontend with `npm ci` and `npm run build`. For a shared origin leave VITE_API_URL empty; for a separate API origin on the same site set the actual API origin and matching CLIENT_URL. Credentialed CORS and the `SameSite=Lax` cookie require this site relationship; confirm it in a real browser. SSE proxy buffering must be disabled.
6. If using the Nivaas bridge, deploy its matching receiver change (or apply `integrations/nivaas-bridge.patch` to the corresponding source), restart Nivaas, and run its receiver test in that environment. The local receiver test was skipped in the verification above.
7. Set `ALERT_WEBHOOK_URL` to the operator's HTTPS webhook and test one terminal failure notification. Restart LeadSathi and verify `/readyz` and alert delivery. For a configured CRM, use Settings -> Integrations -> Send lead to CRM; this intentionally creates or updates a remote record. Check the delivery status and remote fields. For Nivaas, also verify assignment and a pending visit.
8. Perform a controlled real WhatsApp inbound/reply/delivery/takeover/follow-up test before onboarding paying users. Also verify actual media delivery, a call attempt, and the connected CRM. Verify an unavailable CRM creates pending/failed status and retry recovery. Test a process restart while jobs are pending.
9. Confirm active Sales Executives receive new leads in rotation, overdue follow-ups appear for their assignee and the owner, and booked CRM/Positive Customer records appear in Home conversion reporting. The reminder worker checks every 10 minutes and needs a running server.

## Limits that remain before a broad self-serve launch

- The media catalog is managed in AI Knowledge, and CRM catalog snapshots can arrive through signed callbacks. There is no automatic Nivaas inventory pull or live-stock guarantee; verify availability with the business before promising it.
- Lead-form -> subsequent WhatsApp messages still use separate channel conversations. They need explicit identity/context linking before marketing seamless cross-channel handoff.
- Media storage quotas are enforced. Conversation/AI usage quotas, billing, self-serve subscriptions and a multi-client operator console remain future work. Password reset and email verification are implemented, but require a configured sender and a real delivery check. A manually invoiced, supported pilot still needs agreed limits and support ownership.
- No email alert transport or daily-summary scheduler. WhatsApp owner alerts still depend on the owner's messaging window and are not guaranteed outside it; dashboard alerts are retained.
- Leads and Positive Customers now search, filter and page on the server with stable cursors; the API returns totals and filter counts. The Leads page can find records beyond the first 1,000. Inbox, the Home follow-up queue and the Settings CRM lead picker now use server search, totals and numbered pages. Changes to live results can shift rows between pages. Validate query latency with production-sized data before broad launch.
- Tenant-scoped inbound terminal failures have an owner replay control; unscoped legacy or ambiguous jobs still require server-side operator review. CRM jobs have a UI retry control. Webhook alerts require `ALERT_WEBHOOK_URL`; they repeat hourly while failures remain and alert delivery itself must be monitored by the operator.
- SSE remains process-local: use one application instance for the pilot until shared event distribution is implemented. Durable jobs are database-backed, but this is not a load/performance certification.
- Browser sessions now use an HttpOnly, `SameSite=Lax` cookie (`Secure` and `__Host-` in production); SSE uses the cookie without a URL token. Cross-origin browser calls need credentialed CORS and the dashboard and API on the same site. Legacy bearer tokens remain accepted for API clients until their 30-day expiry; browser code no longer stores or sends them.
- Delivery is at least once for webhooks. Receivers must honor event IDs for idempotent side effects; Nivaas deduplicates active leads by phone and active visits, but can repeat activity log entries for duplicate deliveries. External send/DB commit failure boundaries cannot guarantee exactly-once message transmission.
- Site visits created from requests remain scheduled, not confirmed. Sales staff must confirm with the customer. A later request does not overwrite an existing scheduled/confirmed visit automatically.
- Backup/restore tooling, a local drill, and in-app customer retention/deletion controls are complete. Production backup scheduling, encrypted off-host retention, production restore rehearsal, alert ownership, external CRM/Meta deletion procedures, privacy/terms documents, abuse/load testing and browser/accessibility review remain launch work.

Do not label this as fully production-certified. The reliability implementation and local regression checks are complete for this release; actual account configuration and live acceptance tests are still required.
