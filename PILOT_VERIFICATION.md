# Live pilot verification

Started 18 December 2026. This file records observed results, not simulated test outcomes. Use only a business workspace and test customer accounts designated for this pilot. Do not put passwords, access tokens, full phone numbers, or customer message contents in this file.

## Preflight observed locally

| Check | Result | Evidence |
| --- | --- | --- |
| Local PostgreSQL connection | Pass | Read-only connection succeeded; one business exists. |
| Connected channels | Blocked | Only one website channel is connected; no WhatsApp or Instagram channel is connected in the local database. |
| Public deployment | Unknown | Local `PUBLIC_URL` and `CLIENT_URL` point to localhost; no staging/production workspace was identified. A candidate domain mentioned in a source comment did not respond to `/healthz` from this environment, so it was not treated as the pilot target. |
| Meta app configuration | Blocked locally | `META_APP_ID`, `META_APP_SECRET`, and `META_WA_CONFIG_ID` are unset in the local server environment. |
| AI provider configuration | Present locally, unverified live | A Gemini key is set; no real reply or provider delivery was sent. |
| Catalog media storage | Blocked locally | Supabase URL and service-role key are unset. |
| Calling provider | Blocked locally | Twilio settings are unset. The desktop fallback opens WhatsApp chat and logs an attempt; it is not an in-app voice call. |
| CRM connection | Blocked locally | No CRM connection row exists in the local database. |
| Local HTTP readiness | Not running | `http://localhost:4000/readyz` was unavailable when checked; database connectivity was checked separately. |

The local preflight does not establish the state of a separate deployed environment.

## Inputs required for the real run

- Staging or production LeadSathi URL and an owner test login/access method.
- Business workspace to test, plus a WhatsApp test customer number and Instagram test customer account controlled by the tester.
- Connected business WhatsApp number and Instagram account, with Meta app permissions and webhooks active.
- A test product with an in-stock photo in AI Knowledge, and permission to send that asset to the test customer.
- Team member test number for the call step. Specify whether the pilot uses the mobile dialer or configured Twilio owner-first calling.
- CRM test workspace or designated test record that may be created or updated.

## Live journey and pass evidence

Record timestamps, provider message IDs, conversation IDs, delivery states, and screenshots or redacted logs in a private pilot record. Mark each step Pass, Fail, or Blocked; do not infer success from an HTTP 200 alone.

| Step | Action | Pass condition | Status |
| --- | --- | --- | --- |
| 1 | Send a WhatsApp message from the designated test customer. | One conversation appears in Inbox within one minute; the incoming message is stored once. | Blocked |
| 2 | Ask a business question and request an in-stock product photo. | AI replies with facts from Knowledge, the matching photo is sent, and provider delivery status is visible. | Blocked |
| 3 | Send an Instagram DM from the designated test account asking for a matching product. | Conversation, AI reply, media attachment, and provider status appear under Instagram. | Blocked |
| 4 | Take over one conversation and send an owner reply. | Automated replies stop for that conversation; the owner reply reaches the test customer and has a delivery state. | Blocked |
| 5 | Start a call from Inbox or Leads. | One call attempt appears on the lead with caller and time; if using Twilio, confirm the team member and customer legs and final outcome. | Blocked |
| 6 | Send or trigger CRM sync for the test lead. | Delivery reaches the connected CRM once, mapped fields are correct, and remote ID/delivery history are recorded. | Blocked |
| 7 | Check failure and recovery using a controlled test destination or maintenance window. | Failed delivery is visible, retry succeeds after restoration, and no duplicate remote lead is created. | Blocked |

After the run, record the environment, test date, result for each step, unresolved defects, and the person who reviewed provider-side evidence. Remove or clearly label test leads, media, calls, and CRM records according to the workspace's retention policy.
