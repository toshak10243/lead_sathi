# LeadSathi — AI lead agent for Meta ads

CRM setup supports reusable connectors, custom field mapping, encrypted API credentials and signed return callbacks. See [CRM_CONNECTORS.md](CRM_CONNECTORS.md) for supported integrations and setup, and [RELEASE_READINESS.md](RELEASE_READINESS.md) for the current deployment checklist and known limits.

New leads can rotate across active Sales Executives. The lead card supports owned follow-ups and overdue reminders, and Home shows conversions by channel and campaign. Setup and definitions are in [LEAD_WORKFLOW.md](LEAD_WORKFLOW.md).

Business का ad चला → customer ने WhatsApp / Instagram / Messenger / Lead form / website पर message किया → **AI तुरंत reply करता है, lead qualify करता है, hot lead पर owner को alert भेजता है।** Owner जब चाहे chat अपने हाथ में ले सकता है।

```
leadsathi/
├── server/            Node.js + Express + PostgreSQL
│   ├── db/schema.sql  सारी tables
│   ├── src/routes/    webhooks (Meta), api (dashboard), auth, widget
│   ├── src/services/  agent (core loop), ai (Gemini/Claude), meta (Graph API), notify
│   └── public/widget.js   website chat bubble
├── client/            React (Vite) dashboard
│   ├── src/api/real.js    backend से बात करता है
│   └── src/api/demo.js    बिना server के demo (sample data)
└── docker-compose.yml PostgreSQL local चलाने के लिए
```

---

## 1. Local पर चलाना (10 मिनट)

```bash
# Database
docker compose up -d                       # या अपना PostgreSQL 14+

# Backend
cd server
cp .env.example .env                       # DATABASE_URL और Gemini या Claude API key भरें
npm install
npm run db:migrate                         # versioned database migrations
npm run db:seed                            # sample business + login
npm run dev                                # http://localhost:4000

# Frontend
cd ../client
cp .env.example .env
npm install
npm run dev                                # http://localhost:5173
# login: owner@suryaurja.in / solar123
```

The seeded login works locally without an email sender. **New signups, team invitation acceptance, verification emails, and password recovery require `RESEND_API_KEY` and a verified `EMAIL_FROM` sender.** Add those values to `server/.env` before testing those flows. Existing users are treated as verified when the schema is upgraded; newly created users must verify their address before login.

बिना backend के सिर्फ UI देखना हो: `npm run dev:demo`
Client को दिखाने के लिए एक single HTML file: `npm run build:demo` → `client/dist-demo/index.html`

**Meta जोड़ने से पहले भी test कर सकते हो:** Dashboard → AI ज्ञान → "पहले खुद test करें"।

---

## 2. Meta setup (एक बार, DigiInk की तरफ से)

यह सब DigiInk एक बार करेगा। Clients को सिर्फ "Connect" दबाना होता है।

### 2.1 Meta App बनाएँ
1. https://developers.facebook.com → My Apps → **Create App** → type **Business**।
2. App में ये products जोड़ें: **WhatsApp**, **Facebook Login for Business**, **Webhooks**, **Messenger**, **Instagram**।
3. App Settings → Basic से **App ID** और **App Secret** `.env` में डालें।

### 2.2 Webhook (सब channels का एक ही URL)
- Callback URL: `https://api.yourdomain.com/webhooks/meta`  (HTTPS ज़रूरी; local test के लिए `ngrok http 4000`)
- Verify token: वही जो `.env` में `META_VERIFY_TOKEN` है
- Subscribe करें:
  - WhatsApp Business Account → `messages`
  - Page → `messages`, `messaging_postbacks`, `leadgen`
  - Instagram → `messages`

### 2.3 WhatsApp Embedded Signup (client का number जोड़ने के लिए)
1. **Tech Provider** verification शुरू करें और आवश्यक permissions के लिए App Review/Advanced Access लें। Approval timing और requirements अपने Meta app में जाँचें।
2. Facebook Login for Business → **Configurations** → Create → "WhatsApp Embedded Signup" चुनें → **Configuration ID** `.env` में `META_WA_CONFIG_ID`।
3. Allowed domains में अपना dashboard domain डालें।

### 2.4 Permissions (App Review)
Production में clients के pages/numbers जोड़ने के लिए App Review में ये माँगें:
`whatsapp_business_management`, `whatsapp_business_messaging`, `pages_show_list`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `instagram_basic`, `instagram_manage_messages`, `leads_retrieval`, `pages_manage_ads`, `business_management`।
Review से पहले भी आप अपने खुद के page/number पर (जहाँ आप app admin हो) सब test कर सकते हो।

### 2.5 Lead form के लिए WhatsApp template
Lead form भरने वाले को पहला WhatsApp message सिर्फ approved template से जा सकता है।
WhatsApp Manager → Message templates → नया template, नाम `lead_welcome_hi`, language Hindi:
> नमस्ते {{1}} जी! आपने Surya Urja का form भरा था। आपका महीने का बिजली बिल लगभग कितना आता है? 🙏

Customer reply करते ही 24 घंटे की window खुल जाती है और AI normal बात करता है।

---

## 3. Client (business owner) क्या करता है

| Channel | Owner क्या करता है | Password? |
|---|---|---|
| WhatsApp | Channels → "WhatsApp number जोड़ें" → Facebook login → नाम + number → OTP | नहीं। Meta की अपनी window |
| Instagram + Messenger + Lead forms | "Facebook से Continue" → page चुनें → Allow | नहीं |
| Website | एक `<script>` line website में paste | — |

**कौनसा WhatsApp number?**
- **नया number (सबसे आसान):** कोई भी number जो अभी WhatsApp पर नहीं है। OTP के लिए SIM पास होनी चाहिए।
- **पहले से चल रहा WhatsApp Business app number:** Meta का *coexistence* option योग्य accounts में app और API दोनों को चलने देता है। अपने number की eligibility और वर्तमान उपयोग की शर्तें Meta onboarding में जाँचें।
- Personal WhatsApp (normal app) वाला number सीधे नहीं जुड़ता। पहले उसे WhatsApp Business app पर ले जाना होगा।

**Ads कैसे जुड़ते हैं:** Ads Manager में ad बनाते वक्त
- Destination = WhatsApp → यही जुड़ा हुआ number चुनें
- Destination = Messenger / Instagram Direct → यही page
- Instant Form ad → इसी page का form। कुछ अलग setup नहीं।

---

## 4. Production checklist

Meta channel tokens and connector credentials are encrypted before storage; `/widget/*` already has a public endpoint rate limiter. Keep `ENCRYPTION_KEY` stable, and migrate encrypted data before rotating it. If it was unset, existing ciphertext may depend on `JWT_SECRET`.

- [ ] Set production `NODE_ENV`, database, a random `JWT_SECRET` of at least 32 characters, HTTPS `PUBLIC_URL` and `CLIENT_URL`, and a working AI provider. Configure `ENCRYPTION_KEY` and preserve it across deploys.
- [ ] Configure `RESEND_API_KEY` and a verified `EMAIL_FROM` address; send a test verification and reset email. Keep the dashboard and API on the same site so the `SameSite=Lax` session cookie works with cross-origin API calls. For separate origins, set `VITE_API_URL` and the exact dashboard `CLIENT_URL` for credentialed CORS.
- [ ] Complete Meta business verification, required permissions and App Review for the accounts you will connect. Check the Graph API version, token validity and callback subscriptions against the live Meta app. The code defaults to `v21.0`, which [Meta lists as expiring on 21 January 2027](https://developers.facebook.com/docs/graph-api/changelog/versions); upgrade and test before then.
- [ ] Run `npm run db:backup`, restore the archive into an empty disposable database with `npm run db:restore-drill -- /path/to/backup.dump`, then run `npm run db:migrate` against the intended database. Do not run `db:seed` in production.
- [ ] Run the server and client checks below, then test real inbound messages, replies, delivery status, media, handoff and CRM sync with the connected accounts.
- [ ] Keep one application instance until `services/events.js` uses shared event distribution; server-sent updates are currently process-local.
- [ ] Schedule backups, retain encrypted copies off-host, rehearse a production restore, set `ALERT_WEBHOOK_URL` and alert ownership, configure and verify Privacy retention periods, and arrange privacy/terms documents before a broad launch.

For detailed rollout steps and remaining limits, see [RELEASE_READINESS.md](RELEASE_READINESS.md).

Customer export/deletion, retention settings, and the sensitive-data access matrix are documented in [PRIVACY_CONTROLS.md](PRIVACY_CONTROLS.md).
Channel health checks, failed delivery reasons and inbound replay are documented in [CHANNEL_OPERATIONS.md](CHANNEL_OPERATIONS.md).

### Deployment and recovery

GitHub Actions runs migration checks, server and client tests, the client build, and a PostgreSQL backup/restore drill on each push and pull request. `server/db/migrations/` contains immutable numbered SQL files; `npm run db:migrate` records checksums in `schema_migrations` and stops if an applied file changes. Add a new numbered file for every later schema change and update `db/schema.sql` for isolated test databases.

Install PostgreSQL client tools (`pg_dump` and `pg_restore`) on the deployment host. If they are outside `PATH`, set `PG_BIN` to their binary directory. From `server/`, run `npm run db:backup`; it writes a custom-format archive to `BACKUP_DIR` (default `server/backups/`, ignored by Git). Copy the archive to encrypted off-host storage and schedule this command with your host scheduler. The repository does not schedule or retain production backups for you. Cloud media files require a separate storage backup.

For a restore drill, create a fresh disposable database on the same PostgreSQL server, set `RESTORE_DRILL_DATABASE_URL` to that database, then run `npm run db:restore-drill -- /absolute/path/to/backup.dump`. The script rejects the source database and any nonempty target, restores in one transaction, and checks business, conversation, and message counts. It also reports the migration count when the archive contains a ledger; pre-migration archives report zero. Remove the disposable database after reviewing the result. Test production backups on a regular schedule before relying on them.

With no webhook configured, check the local server logs for failed jobs. The owner bell refreshes every 30 seconds and shows unresolved CRM, inbound and intent failures for that business. Open Settings → Integrations and select **Failed deliveries only** to review and retry CRM failures. The server log also covers unassigned inbound failures and process-wide AI failure counts. AI failure counts are cumulative since startup.

Set `ALERT_WEBHOOK_URL` to an operator-owned HTTPS endpoint to receive terminal failure counts for inbound, intent, CRM, and AI jobs. The server checks every minute and repeats unresolved alerts hourly. Configure the endpoint and verify delivery during rollout; `/readyz` also reports queue status.

## 5. API (dashboard)
| Method | Path | काम |
|---|---|---|
| POST | /auth/login, /auth/signup | login with an HTTP-only session cookie or create a business pending email verification |
| GET/POST | /auth/session, /auth/logout | check or revoke the current session |
| POST | /auth/verify-email, /auth/resend-verification | verify an email address or resend its link |
| POST | /auth/forgot-password, /auth/reset-password | request a reset link or change a password |
| GET | /api/me, /api/stats | business + dashboard numbers |
| GET | /api/work-list?view=inbox&page=1&limit=40 | Search and page Inbox, follow-up queue or CRM leads using view inbox, queue or crm. Supports q, channel, filter, unread and sort. Maximum 100 rows per page. |
| GET | /api/workspace-counts | Scoped unread total and owner-only failure counts |
| GET | /api/conversations?tag=hot&q=...&limit=25&cursor=... | server-side lead search, status filter and cursor pagination; returns `items`, `total`, `counts`, `nextCursor` (default 100, maximum 1,000 per page) |
| GET | /api/conversations/:id | chat + messages |
| GET | /api/privacy/customers/:conversationId/export | owner-only customer JSON export |
| DELETE | /api/privacy/customers/:conversationId | owner-only customer deletion |
| POST | /api/conversations/:id/read | mark a conversation read after opening it |
| PATCH | /api/conversations/:id | `{ai_enabled, tag, assigned_to}` |
| GET/POST | /api/conversations/:id/calls | call history + log a call attempt |
| PATCH | /api/calls/:id | record call outcome and duration |
| GET/POST | /api/team | list members or create a member with an invitation |
| PATCH/DELETE | /api/team/:id | update or deactivate a team member |
| POST | /api/team/:id/invite | regenerate a pending invitation |
| PUT | /api/team/:id/payment | create or update a monthly salary payment |
| GET | /api/team/payroll.csv?month=YYYY-MM | export monthly payroll |
| POST | /auth/invite/lookup, /auth/invite | look up and accept a one-time team invitation |
| GET | /api/export.csv | leads CSV export |
| POST | /api/leads/import | import mapped leads; duplicateMode is `skip` or `update` |
| POST | /api/conversations/:id/messages | owner reply |
| GET | /api/positive-customers?theme=...&status=...&score=positive&q=...&limit=25&cursor=... | server-side intent search, filters and cursor pagination; returns `items`, `total`, `counts`, `nextCursor` (maximum 100 per page) |
| GET | /api/positive-customers/count | new intent signal count for the sidebar |
| PATCH | /api/positive-customers/:id | correct theme, assign a team member, or update status |
| GET | /api/media | catalog items + storage usage |
| POST | /api/media/products | create a catalog item |
| POST | /api/media/products/import | import up to 1,000 products from CSV; match names to update existing items |
| PATCH/DELETE | /api/media/products/:id | update or remove a catalog item |
| POST | /api/media/products/:id/media | upload one photo, video, or PDF (bulk UI sends sequentially) |
| DELETE | /api/media/products/:id/media/:mediaId | remove an uploaded asset |
| GET/PUT | /api/knowledge | AI की जानकारी |
| POST | /api/test-chat | बिना Meta के test |
| GET | /api/channels | जुड़े हुए channels |
| GET | /api/channels/operations | owner-only failed inbound jobs and recent failed messages |
| POST | /api/channels/:type/check | owner-only Meta token health check |
| POST | /api/channels/inbound/:id/replay | owner-only replay of a failed inbound job |
| POST | /api/channels/whatsapp/connect | Embedded Signup का code |
| POST | /api/channels/pages, /api/channels/pages/connect | Facebook page connect |
| GET | /api/events | live updates (SSE) |
| GET/POST | /webhooks/meta | Meta webhooks |
| GET/POST | /widget/:key/messages | website chat |

Leads → **Import CSV** accepts CSV files up to 5 MB (5,000 rows maximum), maps columns, normalizes Indian phone numbers, and reports skipped rows. The sample CSV uses `name, phone, status, channel, looking_for, budget, preferred_area, notes`. `.xlsx` import is not supported; export and re-import use the same CSV columns.

## 6. AI Knowledge media catalog

AI Knowledge → **Media & Catalog** lets the owner create catalog items, set category/collection/price range/description/tags/stock, and attach photos, MP4 videos, or PDF catalogs in bulk. The owner can import product details from a CSV (sample available in the tab); existing names are updated without removing their media. Out-of-stock items are excluded from automatic media matching, and replies naming an unavailable item are replaced with an out-of-stock response. The owner can cap photos per reply (0–10) and disable AI price sharing. Catalog-only PDF requests are supported.

Uploads use Supabase Storage. Create a **public** bucket (default `knowledge-media`) for product marketing assets, then set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` in the server `.env`. Never expose the service-role key to the browser. Public bucket objects can be fetched by anyone with their URL; upload only media intended to be public.

`MEDIA_STORAGE_LIMITS` is an optional JSON object mapping business plan names to byte quotas, for example `{"pilot":536870912,"growth":5368709120,"default":536870912}` (512 MiB for pilot/default if not overridden). The server checks stored catalog media usage before each upload.

Current accepted upload limits use WhatsApp Cloud API’s documented maxima: JPEG/PNG/static WebP images 5 MB, MP4 video 16 MB, and PDF 100 MB. Oversized or signature-mismatched files are rejected. Instagram messaging has different limits (PNG/JPEG 8 MB, MP4/PDF 25 MB); WebP and Instagram files above those limits are not sent there. WhatsApp supports static WebP but not animated WebP. See [WhatsApp media types and limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media#supported-media-types) and [Instagram messaging media specifications](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/).

Meta media delivery follows each channel’s messaging window and permissions. WhatsApp/Instagram delivery requires a connected channel and a public Supabase bucket; the dashboard records attachment URLs for sent media.

## 7. Teams

The **Teams** tab lists the owner and staff in its roster and headcount. It manages member profiles, roles, active/inactive access, monthly salary, incentives, deductions, and monthly payment records. Owners can create a one-time invitation link for a member to set their own password; links expire after seven days and can be regenerated. There is no email delivery configured, so the owner must share the copied link privately. Owners manage members and payroll. Manager payroll access is off by default and can be enabled in Settings → Teams; the API hides salary and payment fields and blocks payroll CSV export when it is off. Sales Executives and Support users can access only leads assigned to them, and cannot access Settings, team/payroll data, channels, or AI Knowledge. Role and assignment checks are enforced by the API, not just hidden in the interface.

Leads can be assigned from the Leads table; Positive Customer assignment also assigns the underlying conversation. The Teams view summarizes assigned leads, call attempts, converted leads, and active monthly payroll cost. Attendance and salary-slip PDFs are not included.

## 8. Positive Customers

The sidebar’s **Positive Customers** view groups AI-detected price enquiries, call requests, site visits/bookings, and ready-to-buy signals. It keeps the customer’s triggering message and AI reason, and supports opening the conversation, calling, assigning a team member, correcting the theme, and marking an entry done, booked, or not interested. All detected signals remain visible for the single-theme examples; **Positive only** filters to customers whose total score meets the configured threshold. Repeated signals in the same theme count once toward that total. Correcting a theme recalculates its points while retaining bonuses. Every saved customer message creates a durable intent job, so rapid messages are analyzed separately and pending jobs resume after a server restart. The Settings tab lets the owner choose the sidebar label, enable themes, set per-theme confidence thresholds and score points, add custom themes, and configure the positive-score threshold and budget-sharing bonus. Default thresholds and scores are starting values and can be changed for each business.

## 9. Calling

The Inbox header, lead detail panel, Leads table, and Positive Customers entries offer a **Call** action. On mobile it opens the phone dialer. On desktop, when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` are configured, Twilio calls the signed-in team member's phone first and then bridges the customer. Set each team member's phone number in Team settings. The Twilio number needs voice capability and permission to dial both destinations. `PUBLIC_URL` must be public HTTPS so Twilio can send signed status callbacks. Call history then updates connected/missed/no-answer and duration automatically. Without Twilio configuration, desktop opens WhatsApp chat and the team records the outcome manually. Every attempt is logged; older calls are available through **Load older calls**. Call recording and AI call summaries are not enabled.

Twilio owner-first click-to-call is the Phase 2 telephony alternative. WhatsApp Business Calling API inside the browser is not enabled; it requires an eligible Cloud API number, user permission for outbound calls, WebRTC signaling, and separate pricing review. See Meta’s [Calling API overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling), [business-initiated calling guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/business-initiated-calls), and [calling price card](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/pricing).

---

## Real estate / builders ke liye (Nivaas ke saath)

Settings → Business → Industry **Real estate** chunte hi AI ye details collect karta hai: configuration (2/3/4 BHK), budget, preferred area/project, self use ya investment, timeline, site visit ka time. Leads table aur Inbox ka lead panel bhi inhi fields ke hisaab se badal jaata hai (solar me: city, bill, roof, timeline, system).

Builder platform **Nivaas** se jodne ke liye: Nivaas → Settings → LeadSathi & WhatsApp se webhook URL copy karke yahan Settings → Integrations → Webhook URL me paste karein. Hot lead / site visit hote hi lead Nivaas me sales agent ya broker ko assign ho jaati hai.

## Plans and launch checks

Owners can open **Settings → Plan & usage**. Conversation allowances follow the existing Pilot (500), Starter (300) and Growth (unlimited) tiers. New conversations count by creation date in India, including imports and test conversations. At 80% and 100% the page highlights usage. No leads are blocked or charged. A request is pending until cancelled or handled manually. Operators can list pending requests with `SELECT business_id, plan, requested_at FROM plan_requests ORDER BY requested_at`. No checkout or automatic entitlement change is connected.

Migration 0004 adds aggregate reporting from per-response AI records. Token tracking starts after migration. Set `AI_RATES_USD_PER_MILLION` in the server environment to a JSON object keyed by `gemini:MODEL` or `anthropic:MODEL`, replacing MODEL with the configured model name. Each entry has numeric `input` and `output` rates in USD per million tokens. Restart the API after changes. Rates affect future estimates only. Calls with missing usage, missing rates or cached tokens are excluded from cost estimates. The estimate covers successful provider responses, including intent analysis, test calls and retries. It excludes taxes and additional provider fees.

Run `npm run check:launch` in server/ against the intended environment. It checks launch configuration and migration checksums without writing data or sending provider requests. Blockers return a nonzero exit code. Verify real credentials, account access, backup scheduling and payment processing separately.

## Super Admin

Open `http://localhost:5174/#platform` with the demo running on port 5174 to try sample reviews and receipts. Demo entries reset when the page reloads.

For the API, back up the database and run `npm run db:migrate` from server/. Migration 0005 adds request IDs, plan decisions and manual receipts. Access is disabled by default. Set `SUPER_ADMIN_USER_IDS` in server/.env to a comma-separated list of explicitly authorized user UUIDs and restart the API. Only active, verified owners in this list can open **Manage → Super Admin**. Remove the ID and restart to revoke platform access. Use a dedicated operator account with private credentials. Never authorize the shared seed login.

The directory searches business names and IDs. Usage and recorded receipts are monthly totals in India time. AI estimates exclude unpriced responses. Review a pending plan request to approve or decline it. An approval changes the plan immediately. The server rejects cancelled, replaced and previously reviewed requests. Both decisions and receipts store the acting user ID. History shows the latest ten entries per category.

Record only payments already received outside LeadSathi. Enter the INR amount and a unique non-sensitive receipt reference. The entry is permanent in the dashboard. It does not collect funds, activate a plan, generate an invoice or issue a refund.

## Verification

Run `npm test` in `server/`, and `npm test` plus `npm run build` in `client/`. The server integration tests use isolated PostgreSQL schemas and simulated external providers; they do not certify a live Meta, AI, CRM or calling account. The client tests cover CSV parsing and mapping, not browser layout or accessibility. See [RELEASE_READINESS.md](RELEASE_READINESS.md) for the last recorded results and live acceptance steps.

## Customer 360°

Open **Lead details → Customer 360°** in Leads or Inbox. Owners and managers can review matches by Indian mobile number or search by name or phone. Confirm the identity before linking. To add several records, keep the same profile open and link each individual conversation. Open a different member of the profile to unlink the current one.

Links combine the history view only. Original messages, call logs, assignments, campaign sources, AI context and privacy export/deletion rules stay separate from linking. Sales and support see only their assigned conversations. Run `npm run db:migrate` in `server/` after backing up the database to install migration 0006.

## Sales workspace

Back up the database, apply migration 0007 with `npm run db:migrate` in `server/`, restart the API and open `#sales`. The live workspace refreshes every minute. Dates use India Standard Time. Demo data resets on reload and runs without background workers.

- **Lead scores** rank open conversations first. Qualification contributes up to 30 points, a phone number 10, budget or electricity bill 15, purchase timeline 10, strongest active AI intent confidence 20 and an upcoming meeting 15. These are prioritization rules using existing AI and team data. No extra model call is made. A score is not a probability of purchase.
- **Unattended** flags an unanswered customer message, form submission or imported lead after 30 minutes, including outside business hours. A successful human reply, connected call, completed meeting or manual acknowledgment clears the current wait. AI replies do not count. The bell alerts once per wait during the first 24 hours. Older waits remain in the list.
- **Follow-ups** schedule internal reminders after 1, 24 and 72 hours or after 1, 3 and 7 days. Each interval runs from enrollment. Customer replies, sale recording and terminal CRM states stop the sequence. Missed steps are combined on restart. Existing outbound automation in Settings remains separate.
- **Calendar** books internal appointments for the assigned team member or the person booking an unassigned lead. Rescheduling uses the current assignee. Overlapping appointments for the same host or lead are blocked. A running server checks every minute for meetings starting within 15 minutes. Alerts appear in the workspace bell. No external invites are sent.
- **Revenue** lets owners and managers record one editable INR sale per conversation and enter total monthly spend by campaign. Campaigns with the same name share a row across channels. Revenue uses sale date. Conversion measures the share of inquiries created in the selected month with a recorded sale to date. Marketing ROI uses revenue less campaign spend divided by spend, without product or overhead costs. Missing spend suppresses overall ROI. Customer 360° links do not combine sales.
