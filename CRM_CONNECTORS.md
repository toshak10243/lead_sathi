# CRM connectors

LeadSathi is independent of any one CRM. Each business has one primary connector, with a common lead format and optional signed callbacks. An automation receiver can fan out to multiple tools.

## Available connectors

| Connector | Outbound behavior | Setup |
| --- | --- | --- |
| Custom webhook | Standard JSON lead envelope | Receiver URL from your CRM or automation |
| Nivaas | Existing bridge-compatible envelope | Organization-specific Nivaas bridge URL |
| HubSpot contacts | Phone search, contact creation/update | Private app token with contact read/write access |
| Custom CRM API | POST mapped JSON, PATCH by returned ID | Create/update URLs, response ID path and authentication |
| Zoho via automation | Standard webhook to your integration workflow | Workflow must perform Zoho authentication and mapping |
| Google Sheets via automation | Standard webhook to your integration workflow | Workflow must write/update spreadsheet rows |

Zoho/Sheets are automation routes, not native OAuth integrations. HubSpot uses its documented [contact API](https://developers.hubspot.com/docs/api-reference/legacy/crm/objects/contacts/guide). No live provider account was accessed during implementation.

## Configure a business

1. Sign in as the owner. Open Settings -> Integrations.
2. Choose the connector. The screen states whether it is direct, custom API or automation-based.
3. Enter the public HTTPS receiver/create URL. HubSpot's destination is fixed and does not require this input.
4. Select no authentication, bearer token or API-key header. Credentials are encrypted at rest and are never returned after saving. A URL change to a different origin requires a replacement credential; a saved credential is not silently sent to that new origin.
5. For a custom API, enter an update URL containing `{id}` and a JSON response ID path, such as `id` or `result.id`. Updates use PATCH. Test/update endpoints must share the create endpoint's origin.
6. Map LeadSathi source fields to CRM field names. Dotted destination paths create nested JSON. A custom API can wrap fields in a body root such as `data` or `properties`. Preview mapping never sends a network request.
7. Choose a duplicate key and action. Save the connector.
8. Test the saved connection. HubSpot performs a read-only GET. Other connectors perform a GET only when a test URL is supplied. Without that URL the result explicitly says the remote CRM was not tested.
9. In delivery history, choose an existing lead with a phone and click Send lead to CRM. This intentionally creates/updates a real CRM record. Verify the record in the CRM.

The receiver must be public HTTPS on port 443. Private/local addresses, URL credentials, cross-origin credential forwarding and redirects are rejected. For local integration development, use isolated HTTP tests rather than bypassing the production destination policy.

## Duplicate handling

- HubSpot searches by phone before creation and remembers returned IDs for subsequent updates. Multiple search matches fail for human review. An existing contact with differently formatted phone data may need reconciliation; no universal duplicate guarantee is possible across arbitrary CRM data. Phone is the native HubSpot matching key.
- Custom API remembers IDs for records created through LeadSathi. It cannot discover unrelated pre-existing records in an arbitrary API. Implement an upsert create endpoint or use your receiver's lookup logic when migrating an existing CRM. A missing returned ID is a failure, not a silent success.
- Standard webhook envelopes include `dedupe_key`, `duplicate_action`, `event_id` and idempotency headers. Your receiver must enforce those rules. When a remote ID has already been recorded, skip mode can avoid another outbound write locally.
- Mapping/target changes create a configuration revision and cancel jobs built for older settings. Send an existing lead again to apply the new configuration. Credential rotation also creates a revision. Old failed jobs cannot be retried against a different configuration accidentally.
- Pausing/resuming preserves pending jobs and does not change the configuration revision. Paused businesses do not block other businesses' deliveries.
- Webhook delivery remains at least once. Honor Idempotency-Key / X-LeadSathi-Event-Id to avoid repeating side effects after a timeout.

## Common webhook envelope

```json
{
  "schema_version": "1.0",
  "event_id": "delivery-uuid",
  "event": "hot_lead",
  "reason": "lead_updated",
  "business": "Example business",
  "dedupe_key": "919999999999",
  "duplicate_action": "update",
  "lead": {
    "id": "leadsathi-conversation-uuid",
    "name": "Customer name",
    "phone": "919999999999",
    "channel_type": "website",
    "tag": "hot",
    "summary": "Qualified inquiry",
    "lead_fields": {"budget": "Customer-stated budget"}
  },
  "mapped_fields": {"YourBudgetField": "Customer-stated budget"}
}
```

`mapped_fields` is included when mapping is configured. The original `lead` envelope is retained for Nivaas/backward compatibility. Custom API and HubSpot connectors send their own mapped request formats instead.

## Optional two-way updates

Callbacks are a vendor-neutral integration contract, not an automatic subscription to every CRM's native webhook format. Configure your CRM workflow/Make/Zapier/n8n/custom server to translate its events into the following format.

In Settings -> Integrations, save the connection, create a callback signing secret, and copy it into the sending workflow. It is displayed only on generation. Rotating it invalidates the old secret immediately. The callback URL is:

```text
https://YOUR-LEADSATHI-API/webhooks/crm/BUSINESS-UUID
```

For each POST, set these headers:

```text
Content-Type: application/json
X-LeadSathi-Timestamp: CURRENT_UNIX_SECONDS
X-LeadSathi-Signature: LOWERCASE_HEX_HMAC_SHA256
```

Sign `timestamp + '.' + exact_raw_JSON_body` using the callback secret. Requests older/newer than five minutes are rejected. Use a unique event_id for each logical update; repeated event IDs are acknowledged without applying changes again. Callback writes are tenant-scoped and atomic.

### Lead stage or assignment

```json
{
  "event_id": "your-crm-event-123",
  "type": "lead.updated",
  "conversation_id": "ORIGINAL-LEADSATHI-CONVERSATION-UUID",
  "data": {
    "stage": "booked",
    "assigned_to": "Sales agent name or CRM identifier",
    "remote_id": "crm-record-id"
  }
}
```

Supported stages: new, contacted, qualified, visit_scheduled, visit_done, negotiation, booked, lost, opted_out. Terminal booked/lost/opted_out stages stop automated replies and follow-ups and cancel in-flight AI output through the automation version check. Reopening does not automatically resume AI; the owner must do that after the CRM update. Assignment metadata appears in the Inbox lead panel; it does not provision a local staff user.

### Catalog updates

```json
{
  "event_id": "catalog-batch-123",
  "type": "catalog.upsert",
  "items": [
    {
      "id": "stable-product-id",
      "name": "Product, service or project",
      "description": "Approved business details",
      "price": "Confirmed starting price",
      "availability": "Last reported availability",
      "location": "Service area or project location",
      "url": "https://YOUR-PUBLIC-PRODUCT-OR-BROCHURE-LINK",
      "active": true
    }
  ]
}
```

Send up to 200 items per event. The stable item ID updates the same row. Mark withdrawn items active:false; omitted items are not deleted. Active items are appended to the AI's knowledge context with last-sync timestamps (up to 50 most recently updated items and a bounded text budget). This is a snapshot, not a live inventory lookup. The AI is instructed to request confirmation on conflicting prices/details. Catalog content is shown under CRM settings and does not overwrite manually entered knowledge.

## Operational boundaries

- One primary connector per business; use automation for multi-destination workflows.
- Tokens are supplied/rotated by the owner. Native OAuth installation/refresh flows are not implemented.
- No automated pull polling of vendor catalogs; configure a signed push workflow. No live-stock guarantee.
- Source conversation IDs must be retained in the receiving CRM to address return callbacks reliably.
- HubSpot contact writes do not create deals, meeting bookings or owner assignments automatically.
- Existing CRM lead/source mappings still require testing in the customer's account. Custom properties, vendor limits and workflow permissions vary.
- External account configuration and live delivery acceptance remain deployment checks.

## Tests and migration

Run server/db/schema.sql using `npm run db:init` before deploying this release. It adds crm_connections, crm_record_links, crm_callback_events, crm_catalog, configuration revisions and conversations.crm_state. Existing saved webhook settings remain a fallback until a connector is explicitly saved. No Nivaas code change is required for this common connector layer.

`cd server; npm test` exercises mapping safety, HubSpot search/create/update/skip using mocked transport, custom API bodies/ID tracking, legacy envelope compatibility, encryption/redaction, config revision cancellation, pause/resume, signed callbacks, cross-tenant rejection, replay protection and catalog storage alongside the earlier reliability suite. Tests use isolated schemas and never send to real CRM/AI services.
