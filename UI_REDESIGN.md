# LeadSathi interface and verification

## Coverage

| Surface | Components and behavior |
| --- | --- |
| Workspace | Grouped navigation, collapsed rail, mobile drawer, breadcrumbs, slash shortcut for lead search, unread indicators, alerts, account controls and theme switch |
| Overview | Date picker, grouped metrics, interactive daily SVG plot, source doughnut, searchable and sortable follow-up queue, setup checklist, funnel and conversion report |
| Inbox | Channel and unread filters, conversation list, chat, takeover, calls and responsive lead details with history, notes, follow-up and privacy actions |
| Leads | Source and creation dates, activity sorting, page selection, selected CSV export, column visibility, density, assignment, import wizard and links to Inbox details |
| Positive Customers | Theme filters, signal details, interest, last interaction, AI summary, assignee and actions |
| Channels | Integration cards, health, setup instructions, connection wizards, disconnect confirmation and failure history |
| AI Knowledge | Business knowledge editor, save feedback, load retry, preview, media library and catalog deletion confirmation |
| Teams | Headcount, member and payroll tables, team forms and activation confirmations |
| Settings | Existing grouped preferences, integrations, privacy and appearance synchronized with the header |
| Authentication | Shared split layout for login, registration, invitations, verification, resend and password recovery |

## Implementation map

- `client/index.html` initializes the saved appearance before React renders. `client/src/styles.css` defines dark and light tokens and shared styles for buttons, forms, toggles, cards, segmented controls, tables, pagination, tags, tabs, dialogs, toasts, charts and focus states.
- Dark defaults use #090C16 for the canvas, #0E1220 for navigation, #121725 for surfaces, #272E40 for borders and #FF9954 for primary accents. Inter falls back to Segoe UI and Arial. Standard corners are 8 and 12 px.
- `client/src/App.jsx` owns the workspace and global search. `client/src/components/ui.jsx` provides shared icons, branding, search, loading, empty and retry states, modal and confirmation controls. `client/src/components/MediaCatalog.jsx` uses the same confirmation flow.
- Updated files under `client/src/pages/` are Home, Inbox, Leads, PositiveCustomers, Channels, Knowledge, Teams, Settings and Login (JSX). Existing forms and wizards inherit the shared styles.
- `client/src/api/real.js`, `client/src/api/demo.js` and `server/src/routes/api.js` support the analytics and list filters. `server/tests/reliability.test.js` checks the overview, invalid dates and filtered cursor traversal. No schema changes or new dependencies.

## Data and limits

The overview groups conversations by creation day in the browser's time zone, up to 366 days. Qualification uses current hot or warm status. AI handling counts conversations with a successful AI reply. Reply time averages the delay to the next successful AI reply per customer message, then averages across timed conversations. The demo estimates creation from the first message. No historical change in qualification or human speed comparison is inferred.

The range controls metrics and charts. The queue shows current work, combining up to 100 overdue records with up to 1,000 hot leads by conversation ID. Inbox filters operate on up to 1,000 loaded conversations. Conversion reporting has its own period and returns up to 100 groups. Overview CSV exports all leads permitted by the existing endpoint. Bulk selection on Leads is page-local.

## Verification

- Run `npm.cmd test --prefix client`, `npm.cmd test --prefix server`, `npm.cmd run build --prefix client` and `git diff --check`. This JavaScript project has no separate TypeScript check.
- In Chrome, check all eight workspace routes at 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920 px. The 224 px navigation collapses to 70 px or a drawer at 820 px and below. Charts stack and reduce label density. Wide tables scroll inside their panels.
- Use the local sample account to check login and logout, required fields, password visibility, theme switching, date ranges, slash search, Escape, import dialog, lead details, cancellation of deletion, catalog navigation and the mobile drawer.
- Before release, verify external provider connections, actual outbound delivery and account links in a staging tenant. Browser checks use sample data and avoid external sends and destructive confirmations. Local captures stay in the ignored `ui-previews/` folder.
