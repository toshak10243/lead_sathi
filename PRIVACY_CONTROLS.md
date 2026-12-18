# Privacy controls and access review

Reviewed against the repository on 18 December 2026. This is a technical access and data-flow review, not a legal determination.

## Customer export and deletion

An owner can open a lead card in Inbox and choose **Export customer data** or **Delete customer data**. The API routes are `GET /api/privacy/customers/:conversationId/export` and `DELETE /api/privacy/customers/:conversationId`. They require an active owner session and verify that the conversation belongs to that business. The JSON export includes linked contacts with the same valid Indian phone number, conversations, messages and media references, calls, positive-customer signals, notifications, and CRM delivery status. It excludes credentials, payroll, and CRM connection secrets. Responses use `Cache-Control: private, no-store`.

Deletion removes those linked contacts and their dependent rows in one database transaction. It cancels pending CRM deliveries first, removes matching CRM record links and customer-specific audit entries, and records a receipt without a name or phone number. A currently processing intent job causes a retryable conflict. A contact without a usable phone is handled alone; matching by phone can combine two people who share a number, so the owner should inspect the export before deleting.

This deletion is limited to LeadSathi's relational customer records. It does not delete records already delivered to an external CRM or Meta, copies in database backups, public product catalog objects, or raw failed inbound webhook bodies that cannot be safely attributed to one business. Handle those separately. Failed inbound payloads are scrubbed by the retention worker after the configured period.

## Retention

Settings → Privacy offers three periods:

| Data | Setting | Default | Behavior |
| --- | --- | ---: | --- |
| Customer records | `customer_days` | 0 (off) | Hourly cleanup deletes linked chats only when every linked conversation has been inactive longer than the period; conversations with pending/processing intent or pending CRM jobs are skipped. |
| Audit activity | `audit_days` | 0 (off) | Hourly cleanup deletes older audit entries for that business. |
| Failed inbound payloads | `failed_job_days` | 30 days | Hourly cleanup replaces old failed raw webhook bodies with `{}`. Since inbound jobs are not business-scoped, the shortest configured period applies globally. |

Changing these settings takes effect at the next hourly cleanup. The customer policy starts disabled to avoid deleting existing data on upgrade. Backups and external services have independent retention periods; configure those in the deployment environment.

## Access review

| Data | Owner | Manager | Sales Executive / Support | Public |
| --- | --- | --- | --- | --- |
| Chats and customer phones | All business leads | All business leads | Assigned leads only | No dashboard access |
| Customer JSON export/deletion | Yes | No | No | No |
| Lead CSV export | Yes | Yes | No | No |
| Product catalog and media management | Read and change | Read only | No | Uploaded catalog objects currently use public URLs |
| Team roster | Yes | Yes | No | No |
| Salary and payment fields | Yes | Only if owner enables manager payroll access | No | No |
| Payroll CSV and payment changes | Export/change | CSV only if enabled; no payment changes | No | No |

The API enforces role and tenant checks rather than relying on hidden UI controls. Integration tests cover owner-only privacy routes, cross-business access, sales access, and salary redaction. This follows [OWASP's guidance on object-level](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/) and [property-level authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/).

### Remaining access work

- Catalog objects use public storage URLs so Meta can fetch them. Treat product media as publicly shareable; use private objects and short-lived signed delivery URLs before accepting sensitive customer media.
- The Inbox list still fetches its first 1,000 rows in the browser. This is a scale limit, not a role bypass, because the API applies assignment scope.
- Run a browser and proxy review before production: verify sensitive responses are not cached by a CDN, test mobile lead-card deletion, and check that external CRM deletion requests and backup expiry are operational.
