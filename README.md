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
| POST | /api/conversations/:id/messages | owner reply |
| PATCH | /api/conversations/:id | `{ai_enabled, tag}` |
| GET/PUT | /api/knowledge | AI की जानकारी |
| POST | /api/test-chat | बिना Meta के test |
| GET | /api/channels | जुड़े हुए channels |
| POST | /api/channels/whatsapp/connect | Embedded Signup का code |
| POST | /api/channels/pages, /api/channels/pages/connect | Facebook page connect |
| GET | /api/events | live updates (SSE) |
| GET/POST | /webhooks/meta | Meta webhooks |
| GET/POST | /widget/:key/messages | website chat |

---

## Real estate / builders ke liye (Nivaas ke saath)

Settings → Business → Industry **Real estate** chunte hi AI ye details collect karta hai: configuration (2/3/4 BHK), budget, preferred area/project, self use ya investment, timeline, site visit ka time. Leads table aur Inbox ka lead panel bhi inhi fields ke hisaab se badal jaata hai (solar me: city, bill, roof, timeline, system).

Builder platform **Nivaas** se jodne ke liye: Nivaas → Settings → LeadSathi & WhatsApp se webhook URL copy karke yahan Settings → Integrations → Webhook URL me paste karein. Hot lead / site visit hote hi lead Nivaas me sales agent ya broker ko assign ho jaati hai.
