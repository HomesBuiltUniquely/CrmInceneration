# CRM Inbox V2 — environment

Set on the Next.js app (e.g. `.env.local`):

```env
BASE_URL=http://localhost:8081
NEXT_PUBLIC_CRM_INBOX_V2=1
CRM_INBOX_V2=1

# WebSocket to NotifyProject (bell live updates). Required when CRM inbox v2 is on.
NEXT_PUBLIC_NOTIFY_WS_URL=ws://localhost:8080

# Legacy bell only (six list proxies) — not needed when CRM_INBOX_V2=1
# NOTIFY_API_URL=http://localhost:8080
```

Set on Project-ERP (`application-docker.properties` / `application-production.properties` or env):

```properties
hub.notify.base-url=https://notify.hubinterior.com
hub.notify.crm-enabled=true
hub.notify.crm-legacy-enabled=false
hub.notify.api-key=design-notification
```

With `SPRING_PROFILES_ACTIVE=docker` or `production`, defaults in those profile files point at `https://notify.hubinterior.com` unless `HUB_NOTIFY_BASE_URL` overrides.

## Vercel (CRM frontend)

| Variable | Production value |
|----------|------------------|
| `BASE_URL` | `https://hows.hubinterior.com` |
| `NEXT_PUBLIC_CRM_INBOX_V2` | `1` |
| `CRM_INBOX_V2` | `1` |
| `NEXT_PUBLIC_NOTIFY_WS_URL` | `wss://notify.hubinterior.com` |

Redeploy after changing env vars. Without `NEXT_PUBLIC_CRM_INBOX_V2=1`, the top bar keeps the **legacy** six-proxy bell (`localStorage` read state).

`hub.notify.api-key` **must match** NotifyProject `NOTIFY_API_KEY` (`conf/config.env`). If they differ, legacy `meeting_details` can still get rows but **`crm_user_notifications` stays empty** (inbox POST returns 401).

Roll back legacy bell data path only (inbox off):

```properties
hub.notify.crm-legacy-enabled=true
```

Unset `NEXT_PUBLIC_CRM_INBOX_V2` or set to `0`.

## How long notifications stay visible (same as Design)

NotifyProject stores V2 rows in **`crm_user_notifications`** (not legacy `leadDetails`).

| State | Bell visibility | When removed from DB |
|--------|-----------------|----------------------|
| **Unread** | Up to **30 days** from `created_at` | Cleanup every 15m |
| **Read** | Up to **24 hours** after `read_at` | Then deleted |

The bell loads up to **200** rows (newest first), matching Design’s inbox list limit.

If you see data in MySQL but an empty bell:

1. Confirm the row is in **`crm_user_notifications`** for your Hub **`user_id`** (not only legacy tables).
2. **Meetings:** a row in **`meeting_details`** only means legacy notify ran (`hub.notify.crm-legacy-enabled` + `/v1/meetings/*`). The V2 bell needs **`hub.notify.crm-enabled=true`** on Project-ERP so Hub posts to `/v1/crm/inbox/events`.
3. Confirm **`NEXT_PUBLIC_CRM_INBOX_V2=1`** and you are logged in (`crm_token` present).
4. Check the browser console for `[crm-inbox] GET /api/crm/inbox failed` (401/502).
5. If inbox POST failed, check ERP **`hub_notify_outbox`** and Hub logs for `[CrmNotificationService]`.
6. If the row was **read** more than 24h ago, cleanup may have deleted it already.

**Booking bell click:** opens `/booking-token?highlight={dealUuid}&openPanel=1` (no `q=`). Requires `GET /v1/booking-token/deals/{recordId}` on Hub.

## Legacy Notify tables (after cutover)

Once the CRM bell is V2-only and Hub has `hub.notify.crm-legacy-enabled=false`, optionally purge old rows in NotifyProject:

```env
LEGACY_NOTIFY_PURGE_ENABLED=true
LEGACY_NOTIFY_PURGE_DAYS=30
```

Purges `meeting_details`, `leadDetails`, `booking`, `successful` by `created_at` (does **not** touch `crm_user_notifications` / `design_user_notifications`). See [CRM_INBOX.md](../../../NotifyProject/CRM_INBOX.md).