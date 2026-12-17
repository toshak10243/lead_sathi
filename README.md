# LeadSathi — AI lead agent for Meta ads

CRM setup now supports reusable connectors, custom field mapping, encrypted API credentials and signed return callbacks. See [CRM_CONNECTORS.md](CRM_CONNECTORS.md) for supported integrations and setup, and [RELEASE_READINESS.md](RELEASE_READINESS.md) for deployment checks.

Business का ad चला → customer ने WhatsApp / Instagram / Messenger / Lead form / website पर message किया → **AI तुरंत reply करता है, lead qualify करता है, hot lead पर owner को alert भेजता है।** Owner जब चाहे chat अपने हाथ में ले सकता है।

```
leadsathi/
├── server/            Node.js + Express + PostgreSQL
│   ├── db/schema.sql  सारी tables
│   ├── src/routes/    webhooks (Meta), api (dashboard), auth, widget
│   ├── src/services/  agent (core loop), ai (Claude), meta (Graph API), notify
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
cp .env.example .env                       # DATABASE_URL, ANTHROPIC_API_KEY भरें
npm install
npm run db:init                            # tables बनाता है
npm run db:seed                            # sample business + login
npm run dev                                # http://localhost:4000

# Frontend
cd ../client
cp .env.example .env
npm install
npm run dev                                # http://localhost:5173
# login: owner@suryaurja.in / solar123
```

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
1. **Tech Provider** बनें: App Dashboard → WhatsApp → "Become a Tech Provider" (business verification लगेगा, 1–3 हफ्ते)। **ये सबसे पहले शुरू करें।**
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
- **पहले से चल रहा WhatsApp Business app number:** Meta का *coexistence* option, जिसमें number app और API दोनों पर चलता है। शर्त: app हर 13 दिन में कम से कम एक बार खोलना होगा।
- Personal WhatsApp (normal app) वाला number सीधे नहीं जुड़ता। पहले उसे WhatsApp Business app पर ले जाना होगा।

**Ads कैसे जुड़ते हैं:** Ads Manager में ad बनाते वक्त
- Destination = WhatsApp → यही जुड़ा हुआ number चुनें
- Destination = Messenger / Instagram Direct → यही page
- Instant Form ad → इसी page का form। कुछ अलग setup नहीं।

---

## 4. Production checklist
- [ ] `access_token` column को encrypt करें (pgcrypto `pgp_sym_encrypt` या KMS)
- [ ] HTTPS (Nginx + Let's Encrypt, या Render / Railway / AWS)
- [ ] एक से ज़्यादा server instance हों तो `services/events.js` को Postgres `LISTEN/NOTIFY` या Redis पर ले जाएँ
- [ ] Meta business verification + Tech Provider + App Review
- [ ] Page tokens 60 दिन में refresh (system user token लेना बेहतर)
- [ ] Rate limit `/widget/*`

## 5. API (dashboard)
| Method | Path | काम |
|---|---|---|
| POST | /auth/login, /auth/signup | login |
| GET | /api/me, /api/stats | business + dashboard numbers |
| GET | /api/conversations?tag=hot | list |
| GET | /api/conversations/:id | chat + messages |
| PATCH | /api/conversations/:id | `{ai_enabled, tag, assigned_to}` |
| GET/POST | /api/conversations/:id/calls | call history + log a call attempt |
| PATCH | /api/calls/:id | record call outcome and duration |
| GET/POST/PATCH | /api/team | list members, create invite, update member |
| DELETE | /api/team/:id | deactivate a team member |
| PUT | /api/team/:id/payment | create or update a monthly salary payment |
| GET | /api/team/payroll.csv?month=YYYY-MM | export monthly payroll |
| POST | /auth/invite/lookup, /auth/invite | look up and accept a one-time team invitation |
| GET | /api/export.csv | leads CSV export |
| POST | /api/leads/import | import mapped leads; duplicateMode is `skip` or `update` |
| POST | /api/conversations/:id/messages | owner reply |
| PATCH | /api/conversations/:id | `{ai_enabled, tag}` |
| GET | /api/positive-customers, /api/positive-customers/count | detected customer intent signals + new count |
| PATCH | /api/positive-customers/:id | correct theme, assign a team member, or update status |
| GET | /api/media | catalog items + storage usage |
| POST | /api/media/products | create a catalog item |
| POST | /api/media/products/import | import up to 1,000 products from CSV; match names to update existing items |
| PATCH/DELETE | /api/media/products/:id | update or remove a catalog item |
| POST | /api/media/products/:id/media | upload one photo, video, or PDF (bulk UI sends sequentially) |
| DELETE | /api/media/products/:id/media/:mediaId | remove an uploaded asset |

## 6. AI Knowledge media catalog

AI Knowledge → **Media & Catalog** lets the owner create catalog items, set category/collection/price range/description/tags/stock, and attach photos, MP4 videos, or PDF catalogs in bulk. The owner can import product details from a CSV (sample available in the tab); existing names are updated without removing their media. Out-of-stock items are excluded from automatic media matching, and replies naming an unavailable item are replaced with an out-of-stock response. The owner can cap photos per reply (0–10) and disable AI price sharing. Catalog-only PDF requests are supported.

Uploads use Supabase Storage. Create a **public** bucket (default `knowledge-media`) for product marketing assets, then set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` in the server `.env`. Never expose the service-role key to the browser. Public bucket objects can be fetched by anyone with their URL; upload only media intended to be public.

`MEDIA_STORAGE_LIMITS` is an optional JSON object mapping business plan names to byte quotas, for example `{"pilot":536870912,"growth":5368709120,"default":536870912}` (512 MiB for pilot/default if not overridden). The server checks stored catalog media usage before each upload.

Current accepted upload limits use WhatsApp Cloud API’s documented maxima: JPEG/PNG/static WebP images 5 MB, MP4 video 16 MB, and PDF 100 MB. Oversized or signature-mismatched files are rejected. Instagram messaging has different limits (PNG/JPEG 8 MB, MP4/PDF 25 MB); WebP and Instagram files above those limits are not sent there. WhatsApp supports static WebP but not animated WebP. See [WhatsApp media types and limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media#supported-media-types) and [Instagram messaging media specifications](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/).

Meta media delivery follows each channel’s messaging window and permissions. WhatsApp/Instagram delivery requires a connected channel and a public Supabase bucket; the dashboard records attachment URLs for sent media.
| GET/PUT | /api/knowledge | AI की जानकारी |
| POST | /api/test-chat | बिना Meta के test |
| GET | /api/channels | जुड़े हुए channels |
| POST | /api/channels/whatsapp/connect | Embedded Signup का code |
| POST | /api/channels/pages, /api/channels/pages/connect | Facebook page connect |
| GET | /api/events | live updates (SSE) |
| GET/POST | /webhooks/meta | Meta webhooks |
| GET/POST | /widget/:key/messages | website chat |

Leads → **Import CSV** accepts CSV files up to 5 MB (5,000 rows maximum), maps columns, normalizes Indian phone numbers, and reports skipped rows. The sample CSV uses `name, phone, status, channel, looking_for, budget, preferred_area, notes`.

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
