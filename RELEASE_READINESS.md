# LeadSathi: paid pilot readiness

Updated 10 November 2026. This document supersedes the fixed findings in PROJECT_ANALYSIS.md; that analysis remains a historical baseline.

## CRM connector expansion

The follow-up release adds a common connector registry, direct HubSpot contact adapter, custom JSON API adapter, Nivaas-compatible and generic automation webhooks, field mapping/preview, encrypted authentication, duplicate rules, read-only tests and optional signed return callbacks. Closed/opted-out CRM stages stop automation; signed catalog pushes supply snapshot knowledge. Setup and precise capability limits are in [CRM_CONNECTORS.md](CRM_CONNECTORS.md). Zoho and Google Sheets use automation workflows; they are not native OAuth integrations.

The latest suite reports 24 passing tests, including the parent test. Frontend production build passes. Live external credentials/account behavior remain unverified. Run db:init again before deploying the connector expansion; it adds the connector/link/callback/catalog tables and CRM state columns.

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

## Verification

`cd server; npm test` passes 15 reported tests, including the parent test. Tests write only to random, isolated PostgreSQL schemas and remove those schemas afterward. No live AI, Meta or CRM request is sent. AI responses/CRM transport are simulated; the Nivaas receiver test exercises its actual local HTTP route and database schema.

Coverage includes startup/readiness, invalid auth/settings, signup, placeholder identity, updates after an already-hot lead, CRM retry/failure persistence, takeover during generation, removed staff/tenant boundaries, private URL rejection, durable inbound retries, widget cursor/disconnect handling, failed-send persistence, safe AI handoff, and Nivaas name/visit processing.

`cd client; npm run build` passes. Browser visual/accessibility testing and actual provider delivery are not certified by these checks.

The local loopback PostgreSQL schema has been upgraded with `db/schema.sql`. No existing business records were edited. Neither live site has been deployed or modified.

## Deploy this release

1. Back up the production database and preserve its current environment/encryption keys. Do not run db:seed against production.
2. Deploy the LeadSathi source. In server/, run `npm ci`, then `npm run db:init` against the intended database before starting workers.
3. Production requires NODE_ENV=production, DATABASE_URL, a random JWT_SECRET of at least 32 characters, HTTPS PUBLIC_URL/CLIENT_URL, and a valid provider/model configuration. Keep ENCRYPTION_KEY stable; existing installations may have encrypted tokens derived from JWT_SECRET, so do not change encryption derivation without migrating those tokens.
4. Configure Meta App ID/Secret, Embedded Signup configuration and approved lead template for the actual business. Without App Secret webhook signatures fail closed. Check callback subscriptions and permissions in the actual Meta account.
5. Build the frontend with `npm ci` and `npm run build`. For a shared origin leave VITE_API_URL empty; for separate origins set the actual API origin and matching CLIENT_URL. SSE proxy buffering must be disabled.
6. Deploy the matching Nivaas receiver change from the adjacent nivaas/server/src/routes/public.js (or apply integrations/nivaas-bridge.patch to the corresponding source). Restart its backend. No Nivaas schema migration is needed for this receiver patch.
7. Restart LeadSathi, verify /readyz, then use Settings -> Integrations -> Send lead to CRM. This intentionally creates/updates a CRM record. Verify delivered status, real name, project, salesperson and pending visit in Nivaas.
8. Perform a controlled real WhatsApp inbound/reply/delivery/takeover/follow-up test before onboarding paying users. Verify an unavailable CRM creates pending/failed status and retry recovery. Test a process restart while jobs are pending.

## Limits that remain before a broad self-serve launch

- No automatic Nivaas project/inventory -> AI Knowledge sync yet. Knowledge must be maintained manually; do not promise live inventory checks.
- Lead-form -> subsequent WhatsApp messages still use separate channel conversations. They need explicit identity/context linking before marketing seamless cross-channel handoff.
- Plan quotas/billing, self-serve subscriptions, password reset, email verification and a multi-client operator console remain future work. A manually invoiced, supported pilot does not require self-serve billing, but it does require agreed limits and support ownership.
- No email alert transport or daily-summary scheduler. WhatsApp owner alerts still depend on the owner's messaging window and are not guaranteed outside it; dashboard alerts are retained.
- Conversations are still limited to 200 in the dashboard list; pagination/search needs completion before high-volume accounts.
- Inbound terminal failures are persisted in inbound_jobs for operator inspection but do not yet have a dashboard replay control. CRM jobs have a UI retry control.
- SSE remains process-local: use one application instance for the pilot until shared event distribution is implemented. Durable jobs are database-backed, but this is not a load/performance certification.
- Delivery is at least once for webhooks. Receivers must honor event IDs for idempotent side effects; Nivaas deduplicates active leads by phone and active visits, but can repeat activity log entries for duplicate deliveries. External send/DB commit failure boundaries cannot guarantee exactly-once message transmission.
- Site visits created from requests remain scheduled, not confirmed. Sales staff must confirm with the customer. A later request does not overwrite an existing scheduled/confirmed visit automatically.
- Backup/restore drills, monitoring/alert ownership, retention/deletion controls, privacy/terms documents, abuse/load testing and browser/accessibility review remain launch work.

Do not label this as fully production-certified. The reliability implementation and local regression checks are complete for this release; actual account configuration and live acceptance tests are still required.
