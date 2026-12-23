# CRM inbox V2 — cutover checklist

## Staging

1. Deploy NotifyProject with `crm_user_notifications` + `/v1/crm/inbox/*` ([CRM_INBOX.md](../../../NotifyProject/CRM_INBOX.md)).
2. Project-ERP: `hub.notify.crm-enabled=true`, `hub.notify.crm-legacy-enabled=false` (or `true` only for dual-write soak).
3. CRM Next: `NEXT_PUBLIC_CRM_INBOX_V2=1`, `BASE_URL`, `NEXT_PUBLIC_NOTIFY_WS_URL`.
4. **Dedup** — double-save appointment → one row per `(event_id, user_id)`.
5. **Read sync** — mark read on browser A → browser B shows `read_at` (no `localStorage`).
6. **SE RBAC** — SE inbox only rows fan-out for that `user_id` (+ manager chain at write).
7. **Outbox** — stop Notify → create lead → row appears in `hub_notify_outbox` → restart Notify → worker delivers.
8. **WS** — new event → bell refreshes without waiting for 20s poll.

## Production

1. Soak staging 48–72h.
2. Enable `hub.notify.crm-enabled` + FE v2 flag.
3. After bell stable: `hub.notify.crm-legacy-enabled=false`.
4. Remove legacy `/api/crm/meetings/*` and `loadNotifications` usage (optional code delete).
5. Optional: set Notify `LEGACY_NOTIFY_PURGE_ENABLED=true` to delete rows older than 30 days from `meeting_details` / `leadDetails` / `booking` / `successful` (not a table DROP).

## Monitor

- `hub_notify_outbox` rows in `DEAD` status
- Notify HTTP 4xx/5xx on `/v1/crm/inbox/events`
- CRM WS connect failures (fallback poll still runs every 20s)