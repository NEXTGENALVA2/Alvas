# Dakghor Backend

Dakghor এর backend: Messenger, Instagram, WhatsApp, Telegram আর Website chat এর সব message এক inbox এ আসে, AI বাংলা / English / Banglish এ reply দেয়, order নেয়, Steadfast courier book করে। Frontend prototype (`design/prototype`) এর প্রতিটা screen এর জন্য API আছে।

## Stack (কেন এটা)

| অংশ | যা ব্যবহার করেছি | কেন |
|---|---|---|
| Language | **TypeScript (Node.js 22)** | Frontend (Next.js) আর backend একই ভাষায়, team এর সবাই পড়তে পারবে |
| Web framework | **Fastify 5** | Express এর চেয়ে প্রায় ২-৩ গুণ দ্রুত, built-in validation, Swagger docs |
| Database | **PostgreSQL + Prisma 7** | Order, stock, টাকার হিসাব এর জন্য relational DB সবচেয়ে নিরাপদ; Prisma দিয়ে type-safe query আর migration |
| Queue | **Redis + BullMQ** | Webhook এ সাথে সাথে 200 দেয়, AI reply / message পাঠানো background এ হয়, fail হলে retry |
| Realtime | **Socket.IO** | নতুন message, AI reply, order update সাথে সাথে inbox এ দেখায় |
| AI | **Claude API** (`claude-opus-5-5`) | Key না দিলে built-in demo AI চলে, তাই খরচ ছাড়াই test করা যায় |

## চালানো (৫ ধাপ)

Node.js 22+ আর Docker লাগবে (অথবা নিজের PostgreSQL)।

```bash
npm install
cp .env.example .env                 # দরকার হলে মান বদলান
docker compose up -d postgres redis  # database আর Redis চালু
npx prisma migrate deploy            # table তৈরি
npm run db:seed                      # prototype এর sample data
npm run dev                          # http://localhost:4000
```

- API docs (সব endpoint, try করা যায়): **http://localhost:4000/docs**
- Login: `ayesha@example.com` / `password123`
- Redis ছাড়াও চলে: `.env` এ `REDIS_URL=` খালি রাখলে job গুলো API এর ভিতরেই চলে।
- আসল AI চালাতে `.env` এ `ANTHROPIC_API_KEY` দিন (Claude Console থেকে)। Key না থাকলে rule-based demo reply দেয়।

### Frontend থেকে call করা

1. `POST /api/v1/auth/login` → `accessToken` (১৫ মিনিট) + refresh cookie।
2. প্রতিটা request এ header: `Authorization: Bearer <accessToken>` আর `X-Workspace-Id: <workspace id>`।
3. Token শেষ হলে `POST /api/v1/auth/refresh` (cookie নিজেই যায়)।
4. Realtime: `io("http://localhost:4000", { auth: { token, workspaceId } })`।
5. **টাকা সব জায়গায় paisa তে** (৳১ = ১০০)। দেখানোর সময় ১০০ দিয়ে ভাগ করুন। Product / zone তৈরিতে `priceTaka`, `chargeTaka` দেন।

কোন screen এ কোন API লাগবে তার পুরো তালিকা: [`docs/API.md`](docs/API.md)।

### Prototype এর "Simulate a message" button

`POST /api/v1/conversations/:id/simulate { "text": "দাম কত?" }` — customer এর message হিসেবে ঢোকে, পুরো pipeline চলে (AI reply, order, handoff)। Frontend develop করার সময় কাজে লাগবে।

## কী কী আছে

- **Auth ও team**: signup, login, refresh token rotation, password reset, workspace, invite, role (Owner, Admin, Agent, Viewer)।
- **Inbox**: conversation list (All / Unread / Awaiting / Orders filter, search, cursor pagination), message thread, human reply (AI pause হয়), AI on/off, assign, tags, WhatsApp ২৪ ঘণ্টা window, suggested replies, AI draft approve mode, retry, thumbs up/down।
- **AI auto-reply pipeline**: keyword rule → context (শেষ ২০ message, customer, order, catalog, delivery zone, knowledge base) → AI → guardrails (catalog এ নেই এমন দাম বললে আটকায়, complaint / discount / refund এ মানুষের কাছে দেয়) → lead / order তৈরি → courier book → reply।
- **Comments**: post অনুযায়ী comment, AI reply, spam hide, review queue, inbox এ private reply, lead এ convert।
- **Orders**: chat থেকে order card, status timeline, stock কমানো / return এ ফেরত, Steadfast booking, invoice print, CSV export।
- **Leads**: Kanban (New, Contacted, Qualified, Won, Lost)। Order হলে lead নিজে থেকেই Won হয়।
- **Dashboard**: AI কত % message সামলেছে, median reply time, chat থেকে order, দিন অনুযায়ী chart।
- **AI settings**: tone, ভাষা, sign-off, handoff rules, knowledge base (text, file, website), playground, credit limit।
- **Website chat widget**: `<script src="https://your-api/widget.js" data-key="wk_..." async></script>`।
- **Security**: channel token ও courier key AES-256-GCM এ encrypted, webhook signature check, প্রতিটা query workspace দিয়ে আলাদা, rate limit, audit log।

## Live এ যাওয়ার আগে

1. `JWT_SECRET` আর `ENCRYPTION_KEY` নতুন করে generate করুন (`.env.example` এ command দেওয়া আছে)।
2. **Meta (Facebook / Instagram / WhatsApp)**: Meta developer app বানিয়ে App Review এ জমা দিন (কয়েক সপ্তাহ লাগে, তাই আগে শুরু করুন)। Webhook URL: `https://your-domain/api/v1/webhooks/meta`, verify token = `META_VERIFY_TOKEN`। `META_APP_SECRET` দিন। Page connect করতে frontend এ Facebook Login করে `POST /channels/meta` এ page id আর token পাঠান।
3. **Telegram** সবচেয়ে সহজ: BotFather থেকে token নিয়ে `POST /channels/telegram`, webhook নিজে থেকেই set হয়।
4. **Steadfast**: `PUT /couriers/STEADFAST` এ API key আর secret দিন, তারপর `COURIER_MODE=live`। Steadfast panel এ webhook URL দিন (`GET /couriers` এ পাবেন)।
5. `CHANNELS_LIVE=true` করলে আসল customer কে message যাবে। Local এ `false` রাখুন।
6. Production: `docker compose up -d --build` (API + worker + Postgres + Redis), অথবা যেকোনো Node host এ `npm run build && npm start` আর আলাদা `npm run start:worker`।

## Folder

```
prisma/schema.prisma     database (৩০টা table)
prisma/seed.ts           prototype এর sample data
src/routes/              API endpoint (screen অনুযায়ী)
src/services/            inbox, order, lead, comment এর মূল logic
src/ai/                  AI pipeline, prompt, guardrail, Claude ও demo provider
src/channels/            Messenger, Instagram, WhatsApp, Telegram, Web adapter
src/couriers/            Steadfast (Pathao, RedX পরে)
src/jobs/                background job (webhook, AI reply, পাঠানো, courier sync)
public/widget.js         website chat widget
```

## যা এখনো বাকি (পরের phase)

Posts / scheduler, Marketing broadcast, Call center, Billing (bKash / SSLCommerz), Pathao ও RedX, email পাঠানো (invite ও password reset link এখন log এ আসে), PDF knowledge file পড়া, vector search (এখন Postgres full-text search)। Prototype এও এগুলো "later" হিসেবে আছে।
