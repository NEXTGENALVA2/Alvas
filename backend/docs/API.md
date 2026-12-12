# API map for the frontend

Base URL `/api/v1`. Send `Authorization: Bearer <accessToken>` and `X-Workspace-Id` on every workspace route. Money is in **paisa**. Full, clickable reference with request and response shapes: `/docs`.

## App shell (sidebar, top bar)

| UI | Call |
|---|---|
| Workspace name, place, AI credits meter, badges (unread, review, notifications) | `GET /workspace` |
| Workspace switcher | `GET /auth/me` → `workspaces[]` |
| Ctrl+K palette | `GET /search?q=` |
| Bell | `GET /notifications`, `POST /notifications/read { ids? }` |
| Create menu | `POST /orders`, `POST /leads` |

## Messages (three-pane inbox)

| UI | Call |
|---|---|
| List + tabs All / Unread / Awaiting / Orders, search | `GET /conversations?filter=&q=&channel=&cursor=` → `items`, `counts`, `nextCursor` |
| Open a chat | `GET /conversations/:id`, `GET /conversations/:id/messages?before=`, `POST /conversations/:id/read` |
| Send (pauses the AI, like the prototype) | `POST /conversations/:id/messages { text, idempotencyKey }` |
| AI replies switch | `PATCH /conversations/:id { aiActive }` (on also clears "awaiting") |
| Assign, Tags, Customer status | `PATCH /conversations/:id { assigneeId, tags, label }` |
| + Order | `POST /orders { conversationId, items:[{sku|productId, variantId?, quantity}], customerName, phone, address, paymentMode }` |
| + Lead | `POST /conversations/:id/lead { note? }` |
| Suggested replies (AI paused) | `GET /conversations/:id/suggestions` |
| Approval mode drafts | message has `draft: true` → `POST /messages/:id/approve { text? }`, `DELETE /messages/:id/draft` |
| Failed message | `POST /messages/:id/retry` |
| 👍 / 👎 on AI reply | `POST /messages/:id/feedback { value: 1 | -1 }` |
| Details panel: Contact 360, note, insights | in `GET /conversations/:id`; `POST /contacts/:id/notes`, `POST /contacts/:id/insight` |
| WhatsApp window | `window: { closed, label: "23h 41m", secondsLeft }` on each conversation |
| Simulate a customer (dev) | `POST /conversations/:id/simulate { text }` |

Message `from`: `customer`, `ai`, `human`, `system`. `type: ORDER_CARD` messages carry `order { number, status, totalPaisa, trackingCode, items }`. AI messages carry `latencyMs` for "Replied automatically, 1.2 s".

## Comments

`GET /comments?f=all|review|hidden` → posts with comments and `counts`. Actions: `POST /comments/:id/reply { text }`, `/hide`, `/unhide`, `/delete`, `/ai` (let the AI reply), `/lead`.

## Orders

`GET /orders?f=all|open|delivered|returned&q=` (with `counts`), `GET /orders/:id` (uuid or number, includes `timeline`), `PATCH /orders/:id/status { status, note }`, `POST /orders/:id/book-courier { provider? }` (provider key such as `steadfast`; leave out to use the shop's default courier), `GET /orders/:id/invoice` (printable HTML), `GET /reports/orders.csv`.

Statuses: `CONFIRMED → PICKUP_BOOKED → IN_TRANSIT → DELIVERED`, plus `RETURNED`, `CANCELLED`, `PENDING`.

## Leads

`GET /leads` → `stages[{ stage, items }]`, `PATCH /leads/:id { stage, ownerId, note }`, `POST /leads`, `DELETE /leads/:id`. `owner` is `"AI"` when no person owns it.

## Dashboard

`GET /dashboard?period=today|7d|30d` → `aiShare`, `aiReplies`, `humanReplies`, `medianAiReplySeconds`, `ordersFromChat`, `orderValuePaisa`, `series[{ weekday, ai, human }]`, `latestOrders`.

## AI and brand voice

`GET/PATCH /ai/settings` (mode AUTO/APPROVAL/OFF, tone, languages, signOff, handoff switches, wordsToAvoid, extraInstructions, monthlyCreditLimit), `GET /ai/knowledge`, `POST /ai/knowledge { type: TEXT|WEBSITE, ... }`, `POST /ai/knowledge/upload` (multipart file), `DELETE /ai/knowledge/:id`, `POST /ai/playground { question, tone?, history? }`, `GET /ai/usage`, keyword rules `GET/POST/PATCH/DELETE /automation/rules`.

## Store, inventory, channels, team

Products `GET/POST/PATCH/DELETE /products`, `POST /products/:id/variants`, `POST /products/:id/stock { change }`, `POST /products/import { csv }`. Delivery zones `/delivery-zones`, `GET /delivery-charge?address=`. Couriers (pluggable and country-aware, see `src/couriers`): `GET /couriers/providers?country=` lists the providers that serve the shop's country with the credential fields each needs; `GET /couriers` lists connected accounts (secrets come back only as `"set"`); `PUT /couriers/:provider { credentials, active, isDefault }` (empty fields keep the saved value); `DELETE /couriers/:provider`. Status webhooks: `POST /webhooks/courier/:provider/:accountId`. Workspace `country` (ISO 3166-1) and `currency` (ISO 4217) are set on signup or `PATCH /workspace`. Channels `GET /channels`, `POST /channels/telegram|meta|web`, `DELETE /channels/:id`. Team `GET /workspace/members`, `POST /workspace/invites`, `POST /invites/accept`, `PATCH|DELETE /workspace/members/:userId`.

## Realtime (Socket.IO, same port)

Connect with `auth: { token, workspaceId }`. Events:

| Event | Payload | Use |
|---|---|---|
| `message.created` | `{ conversationId, message }` | append to the thread, bump the list |
| `message.updated` | `{ conversationId, message }` | delivery ticks, failed state |
| `conversation.updated` | partial conversation | unread count, AI state, awaiting |
| `ai.replied` | `{ conversationId, messageId, latencyMs }` | "AI replied instantly" toast |
| `comment.created`, `comment.updated` | comment | Comments screen |
| `order.updated` | order | Orders screen, order card |
| `lead.updated` | lead | Leads board |
| `notification.created` | notification | bell |

Send `typing { conversationId }` to show other agents who is typing.

## Errors

`{ "error": "not_found" | "bad_request" | "validation_error" | "unauthorized" | "forbidden" | "conflict", "message": "...", "details"? }`. Messages are written to show to the user.
