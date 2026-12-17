# LeadSathi project analysis

> Historical baseline. Local implementation has since fixed multiple findings below. See [RELEASE_READINESS.md](RELEASE_READINESS.md) for changes, verification and remaining launch work.

Reviewed: 10 November 2026 (Asia/Kolkata).

## Outcome and scope

LeadSathi has a substantial MVP implementation for an AI lead inbox. It is not currently runnable as a full application from this checkout because the backend crashes during startup. The frontend production build passes, and the configured PostgreSQL database accepts a read-only connection. Existing source supports website chat, Meta channels, AI qualification, owner alerts, team management and CSV export, but several workflows have correctness gaps.

This review covers the supplied source, configuration presence, database schema and aggregate channel state, and targeted runtime checks. It does not certify the deployed website, Meta permissions, actual customer delivery, AI credentials, browser rendering/accessibility, or the receiving Nivaas service. No real messages or external AI requests were sent. Application source and database data were not modified. A frontend build generated client/dist.

## Architecture

- Client: React 18, Vite, plain CSS, hash navigation, real/demo API adapters.
- Backend: Node ES modules, Express 4, PostgreSQL through pg, JWT authentication, bcrypt passwords.
- Inbound: Meta webhook or public website widget -> contact/conversation -> customer message -> notification -> AI processing.
- AI: Gemini first, Claude second, scripted offline fallback; returns reply, lead fields, tag, summary and owner alert.
- Outbound: Meta Graph API or website polling; dashboard updates over SSE.
- Background work: process-local inbound/AI queues; follow-up timer implementation.
- Tenancy: business_id scoped dashboard queries; one channel row per business/type.
- Industry fields: solar, real estate and general; definitions duplicated across client/server.

## Feature inventory

| Area | Implemented | Limits / findings |
| --- | --- | --- |
| Home | KPIs, weekly channel chart, funnel, hot leads | Metrics include samples/tests; AI handled means AI enabled, not successful automation |
| Inbox | History, live events, tags, takeover, sample chat | Queued AI can reply after takeover; failure states inaccurate |
| Leads | Filters, search, industry fields, CSV | List stops at 200 without pagination; totals/search therefore incomplete at scale |
| AI Knowledge | Products, FAQs, offers, restrictions, compiled text, tester | Offline fallback ignores knowledge; tester has persistent backend history |
| Channels | Website script, WhatsApp signup, Facebook page selection | Local Meta setup absent; website disconnect is not enforced by widget endpoints |
| Settings | Business, hours, AI controls, follow-ups, alerts, team, integrations | Several settings are stored without executing the advertised behavior |
| Team | Add/list/remove with owner checks for mutations | Existing JWTs survive removal; most configuration APIs permit staff |
| Plan | Plan labels and usage display | No payment flow or server-side plan quota enforcement found |
| Audit | Table and selected writes | Partial coverage; no dashboard audit viewer found |
| Demo | Separate in-memory API and scripted data | Demo success cannot establish backend/integration health |

## Local connection inventory

Only presence/state was inspected; secret values and personal records are intentionally omitted.

| Component | Observed state | What is verified |
| --- | --- | --- |
| PostgreSQL | Configured and reachable | Read-only query succeeds; all nine expected application tables exist |
| Businesses | One row | Aggregate count only |
| Website channel | One row marked connected | Database state only; widget installation on a website is not verified |
| Gemini | API key configured | Key validity, model availability and a successful response are not verified |
| Claude | API key absent | Offline fallback follows Gemini failure |
| Meta | App ID, App Secret and WA Config ID absent | No local WhatsApp/Instagram/Messenger/leadform channel rows |
| Lead template | Name configured | Approval and availability are not verified |
| CRM / Nivaas / Zapier webhook | Zero businesses with URL configured | Generic outbound webhook code exists; receiving system not inspected |
| Encryption | No separate ENCRYPTION_KEY | Token crypto falls back to JWT_SECRET |

These results apply to the supplied local environment, not a potentially different deployed environment.

## Critical and high priority findings

1. **Backend startup fails (confirmed).** `server/src/index.js` uses requestLogger without importing it. Running `node src/index.js` exits with `ReferenceError: requestLogger is not defined`. The file also references logger, pool, inboundQueue and aiQueue without imports; fixing only the first exception leaves more faults. Request logging is registered after the main routes, so successful route handlers would bypass it even after imports are restored.

2. **Local frontend targets the wrong origin (source confirmed).** `client/src/api/real.js` explicitly discards any VITE_API_URL containing localhost, while Vite has no /api or /auth proxy. The documented two-port setup sends requests to the frontend port instead of port 4000. Relative URLs can work when frontend/backend share a properly routed origin; they break the documented local arrangement.

3. **Invalid validation crashes its own error handler (confirmed).** `server/src/middleware/validator.js` reads err.errors.map, but the installed Zod exposes issues. A direct invalid login validation call throws `Cannot read properties of undefined (reading 'map')` instead of returning the intended validation response. Signup schema also strips phone before the auth route reads it, and requires a name although the UI presents it as optional.

4. **Express async failures lack centralized handling (source confirmed).** Express 4 async route handlers mostly have no wrapper/try-catch and the app has no final error middleware. Rejected database operations can escape request handling. Nonexistent conversation PATCH dereferences conv.id after an UPDATE returning no row. Signup performs multiple writes without a transaction, allowing partially created businesses on failure.

5. **Human takeover does not safely stop pending AI (source confirmed).** processAiReply reloads the conversation but never checks ai_enabled before generating/sending. A queued or in-flight reply can still send after takeover. Owner-message endpoint claims to pause AI in its comment but does not update ai_enabled. UI normally toggles first, but API behavior does not enforce the guarantee. Concurrent jobs for the same conversation can produce duplicate/out-of-order replies and overwrite lead fields.

6. **Delivery failure is recorded as success (source confirmed).** AI delivery errors are caught, then the message is saved with default status sent anyway. Missing/disconnected channels silently return null from deliver and are also recorded as sent. Provider message IDs are not persisted for outbound delivery tracking; WhatsApp status webhook updates are ignored. Dashboard history therefore cannot prove delivery.

7. **Follow-ups are inactive and contain another defect (source confirmed).** startFollowups is imported but never called in index.js. Its query omits ch.status, while deliver rejects channels whose status is not connected; after merely enabling the timer, it can save a follow-up without actually sending through Meta. Follow-up counters increment even if AI generation fails. Timer work also bypasses inbound max-reply checks.

8. **Lead-form continuation is unsafe/incomplete (source confirmed).** Lead forms enqueue normal AI processing and separately send a template. deliver permits free-form WhatsApp text for a leadform conversation without evidence of a customer reply. Later WhatsApp replies create a different contact/conversation because identity includes channel_type/external_id, losing the qualification context. Duplicate lead-form webhooks can also repeat template sends after message deduplication returns null.

9. **Fallback can invent business facts (source confirmed).** offline-brain.js ignores saved knowledge, uses hard-coded solar prices, financing/service-area promises, and routes general industries to solar. Its replies expose server/.env setup instructions to customers. Gemini/Claude failures silently enter this mode, while the real dashboard still defaults to AI live. Use an explicit safe failure/handoff behavior for production.

## Security and integration robustness

- `meta.verifySignature` accepts every request when App Secret is absent, which is the local configuration. Enforce required configuration before exposing production webhooks.
- JWT secret has a known development fallback; production startup does not reject missing/default secrets. Tokens last 30 days and requireAuth does not revalidate user membership, so deleting a staff user does not revoke an issued token.
- Most settings, knowledge, channel and export endpoints require login but not owner/admin permissions. Define intended staff permissions before exposing sensitive changes.
- Outbound webhook URL is arbitrary and fetched by the server without a network destination policy: authenticated users can trigger requests to internal destinations. No webhook signing, timeout, durable retry, non-2xx check or delivery history is implemented.
- Meta IDs are indexed but not globally unique. findChannel selects one matching row, so duplicate asset connection across businesses needs an ownership/uniqueness policy.
- Page OAuth pendingTokens is process-local, keyed only by business, has an unused timestamp and no expiry. Multiple users/instances or a restart can break the connect flow; types is not validated against the intended page-channel allowlist.
- Facebook postMessage origin check uses `/facebook\.com$/`, which also matches lookalike hostnames ending in that string. Validate exact allowed origins and safely parse message origins. SDK loading has no error/timeout/retry path.
- Website disconnect does not stop widget processing: channelFor does not check channel status. There is no website reconnect mutation in the website code modal.
- Widget history access relies on the public widget key plus visitorId as the credential. Strengthen visitor identity and review retention/privacy needs before public deployment.
- SSE accepts JWT in the query string. Logging/proxy configuration must avoid recording this token; the current request logger records originalUrl if moved before routes unchanged.
- CSV quotes values but does not neutralize spreadsheet formulas in customer-controlled fields.

## Reliability and scale

- Queue and SSE state are in memory. A server restart loses acknowledged queued webhooks; multiple instances do not share jobs or dashboard events. Dead-lettering is only console output.
- Retrying a whole inbound webhook after a message was inserted can hit message dedupe and skip the unfinished AI/notification work. Deduplication alone does not guarantee completed processing.
- aiQueue.process is registered inside handleInbound rather than once at startup. Queue processing has no per-conversation serialization.
- AI requests and Graph requests have no explicit timeout. AI output is JSON-parsed without schema validation; malformed output can become customer-visible text.
- AI history sends only 20 messages but loads all messages first. Large conversations and the per-row last-message subqueries need measurement and pagination.
- Widget reply POST and polling overlap without message-ID dedupe; advancing since to browser time can skip replies or duplicate them around request races. Browser clock differences affect polling. Reload does not restore older history.
- Widget errors and several frontend initial fetches lack user-visible error/retry handling. Backend/SSE failures can leave stale state while the UI claims the agent is live.
- Public webhook and widget rate limiting share a process-local IP limiter. Production proxy topology and inbound delivery volume need validation.
- Shutdown does not drain jobs/close SSE, timers and database pool cleanly.

## Stored settings / product promises without complete behavior

- Daily summary toggle/time: no scheduler or sending implementation found.
- Alert email: stored; no email transport found.
- Google Sheet URL: explicitly reference-only; needs an external webhook automation to write rows.
- CRM selection: metadata; generic notify webhook is the available implementation. This checkout cannot establish Nivaas assignment behavior.
- Site-visit notifications: no dedicated visit event; webhook dispatch is limited to new_lead/hot_lead. A visit request on an already-hot lead may not dispatch a new CRM event.
- Plan prices/limits: presentation only, with no billing or enforcement.

## Verification performed

| Check | Result |
| --- | --- |
| Frontend production build | PASS: 48 modules transformed, production assets generated |
| Backend startup | FAIL: requestLogger undefined at index.js:38 |
| PostgreSQL read-only connection | PASS |
| Expected schema tables | PASS: businesses, users, channels, knowledge_base, contacts, conversations, messages, notifications, audit_logs |
| Invalid login validator | FAIL: err.errors.map throws |
| Automated test/lint scripts | None declared in the supplied client/server package scripts |
| Browser interaction / visual audit | Not performed |
| Live AI/Meta/CRM calls | Not performed; no customer messages sent |

The first frontend build attempt was blocked by sandbox directory traversal restrictions; rerunning the same build through the approved execution path passed. This was an environment restriction, not a demonstrated frontend code defect.

## Suggested implementation order

1. Restore startup imports and proper error middleware; fix Zod validation and local API routing. Verify login/signup and a real website test conversation.
2. Fix AI takeover, per-conversation ordering, delivery statuses and disconnected-channel behavior. Add focused regression checks for these boundaries.
3. Replace unsafe fallback with knowledge-respecting replies or explicit human handoff. Expose real provider health to the dashboard.
4. Repair follow-up scheduling and lead-form -> WhatsApp identity/window workflow; validate using controlled test recipients.
5. Establish owner/staff permissions, token revocation, configuration validation, webhook destination/signature controls and asset ownership rules.
6. Connect the chosen Meta assets and CRM using the actual deployment environment; verify inbound -> reply -> delivery status -> lead -> owner/CRM event end to end.
7. Complete only the desired product promises: daily summaries/email, payments/quotas, lead pagination and CRM visit updates.
8. Before multi-instance production, introduce durable jobs, shared events, delivery retries/observability, migration discipline, backup/restore and deployment checks.

## Maintenance notes

README production checklist is partly stale: token encryption and widget rate limiting already exist in source, although both still need production validation. Start LeadSathi.command is a macOS shell launcher, not a Windows launcher. No Git repository is initialized in this workspace, so change history/diff protection is unavailable here. Do not run seed/init/launcher scripts casually against an existing production database; they mutate state.
