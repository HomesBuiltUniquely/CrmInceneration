# Quote-open tray — real-time data

## Source of truth (same as Meeting Management)

When a **customer** opens the Design quote link:

1. Design → `POST /v1/quote/customer-view` (Hub)
2. Hub updates lead `quote_sent_info` (`customerQuoteOpenCount`, `lastCustomerQuoteOpenAt`, versions)
3. **If and only if** `customerQuoteOpenCount` **increased**, Hub inserts one row into `crm_quote_open_tray` for the lead **assignee** when they are an active `SALES_EXECUTIVE`
4. CRM polls `GET /api/crm/quote-open-tray` and shows the stacked tray (SE only)

On each list request, Hub also **backfills** missing tray rows from your assigned leads’ `quote_sent_info` (same fields as Meeting Management). That covers cases where step 3 was skipped (assignee name mismatch, Hub not restarted, etc.).

Popup text uses that row: lead name, **Nth open** (total from `quote_sent_info`), assignee, optional version/amount from the same JSON.

## Local setup

- `BASE_URL=http://localhost:8081` in `my-app/.env.local`
- Restart **Project-ERP** after Hub changes
- Log in as the **Sales Executive who owns the lead**
- Open the **customer** quote link (new browser tab session)

## Verify

Browser console (as SE):

```js
fetch("/api/crm/quote-open-tray?limit=5", {
  headers: { Authorization: "Bearer " + localStorage.getItem("crm_token") },
}).then((r) => r.json()).then(console.log);
```

`data` should fill after a real quote open, not before. Rows are scoped to **your** Hub `user_id`.

## Hub logs

On a new open: `quote open tray create userId=... lead=... openCount=...`

If assignee does not map to a user: `quote open tray skip: assignee not resolved`

## If you still see no popup

1. **Restart Project-ERP** after pulling Hub changes (port `8081` must serve `/v1/crm/quote-open-tray`, not 404).
2. **Restart `next dev`** after changing `.env.local` (`BASE_URL=http://localhost:8081`).
3. Role in browser: `localStorage.getItem("crm_role")` should normalize to `SALES_EXECUTIVE`.
4. Lead **assignee** must match your Hub username or full name (tray is for the SE on the lead).
5. Meeting Management must show **customer quote open count &gt; 0** for that lead — tray uses the same JSON.
6. Browser console: `[QuoteOpenTray] list failed` → fix status (401 = not SE token, 404 = wrong Hub, 502 = Hub down).