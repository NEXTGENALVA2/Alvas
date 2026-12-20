# প্রজেক্ট চালানোর সম্পূর্ণ নিয়ম (VS Code)

GitHub থেকে নামিয়ে নিজের computer-এ চালাতে যা যা লাগে সব এখানে। Windows, Mac আর Linux-এ একই নিয়ম।

## সংক্ষেপে

```bash
git clone https://github.com/NEXTGENALVA2/Alvas.git
cd Alvas
npm run setup     # শুধু প্রথমবার
npm run dev       # প্রতিদিন
```

তারপর browser-এ http://localhost:3000 খুলে `ayesha@example.com` / `password123` দিয়ে login করুন।

`.env` ফাইল নিজে বানাতে হয় না, database-ও install করতে হয় না। `npm run setup` দুটোই করে দেয়।

## ১. আগে যা install থাকতে হবে

| কী | কেন | কোথায় |
|---|---|---|
| **Node.js 22 বা নতুন** | পুরো প্রজেক্ট এতে চলে | https://nodejs.org (LTS) |
| **Git** | GitHub থেকে নামাতে | https://git-scm.com |
| **VS Code** | code দেখতে ও চালাতে | https://code.visualstudio.com |

ঠিকমতো আছে কিনা দেখুন: `node -v` লিখলে `v22` বা তার বেশি আসবে, `git --version` লিখলে একটা সংখ্যা আসবে।

Docker লাগে না। থাকলে ব্যবহার করতে পারেন (নিচে "অন্য database" দেখুন)।

## ২. নামানো আর VS Code-এ খোলা

1. VS Code খুলে `Ctrl+Shift+P` চাপুন, `Git: Clone` লিখে Enter দিন।
2. এই ঠিকানা দিন: `https://github.com/NEXTGENALVA2/Alvas.git`, তারপর কোন folder-এ রাখবেন বেছে নিন।
3. নামানো শেষে **Open** চাপুন। পুরো `Alvas` folder খুলবেন, শুধু `frontend` বা `backend` না।
4. "Do you trust the authors" এলে **Yes** দিন। Extension install করতে বললে **Install** দিন (Tailwind, ESLint, Prisma; না দিলেও প্রজেক্ট চলবে)।

## ৩. প্রথমবারের setup

VS Code-এ **Terminal → New Terminal** খুলে লিখুন:

```bash
npm run setup
```

কয়েক মিনিট লাগে, internet লাগবে। যা যা করে:

1. backend আর frontend-এর সব package নামায়।
2. `backend/.env` আর `frontend/.env.local` বানায়, নতুন গোপন key সহ।
3. একটা local PostgreSQL database চালু করে (Prisma-র সাথে আসে, আলাদা install নেই)।
4. সব table বানায়।
5. demo দোকান ভরে: পণ্য, অর্ডার, চ্যাট, কর্মচারী, ওয়েবসাইট।

শেষে `Ready.` দেখালে কাজ শেষ। আবার চালালেও ক্ষতি নেই: আগের `.env` আর data যেমন ছিল তেমনই থাকে।

## ৪. চালানো

```bash
npm run dev
```

অথবা VS Code-এ `Ctrl+Shift+B` চাপুন। Database, backend আর frontend একসাথে চালু হয়।

| কী | ঠিকানা |
|---|---|
| Dashboard | http://localhost:3000 |
| API-এর সব endpoint | http://localhost:4000/docs |
| demo দোকানের website | http://localhost:4000/s/example-gadget |

বন্ধ করতে ওই terminal-এ `Ctrl+C`। Code বদলে save করলে পাতা নিজে থেকে বদলে যায়।

**Demo login** (সবার পাসওয়ার্ড `password123`):

| ইমেইল | কে | কী দেখতে পায় |
|---|---|---|
| `ayesha@example.com` | মালিক | সব কিছু |
| `care@example.com` | Customer care | চ্যাট, কমেন্ট, অর্ডার, কল, inquiry; পণ্য শুধু দেখা, cost দেখে না |
| `content@example.com` | Content poster | পোস্ট, কমেন্ট, ওয়েবসাইট; অর্ডার বা টাকার হিসাব না |
| `counter@example.com` | Sales counter | POS আর স্টক দেখা |

## ৫. `.env` ফাইল

`.env`-এ গোপন key থাকে, তাই এটা **ইচ্ছা করেই GitHub-এ নেই**, আর কখনো দেবেন না। GitHub-এ আছে শুধু নমুনা: `backend/.env.example` আর `frontend/.env.example`। `npm run setup` সেখান থেকে আসলটা বানায়।

**`backend/.env`-এর দরকারি মান**

| নাম | কী | setup যা বসায় |
|---|---|---|
| `PORT` | backend কোন port-এ চলবে | `4000` |
| `PUBLIC_URL` | backend-এর ঠিকানা | `http://localhost:4000` |
| `FRONTEND_URL` | dashboard-এর ঠিকানা (invite আর password reset link) | `http://localhost:3000` |
| `CORS_ORIGINS` | কোন ঠিকানা থেকে API ডাকা যাবে, কমা দিয়ে | `http://localhost:3000` |
| `DATABASE_URL` | database-এর ঠিকানা | local database |
| `DATABASE_POOL_MAX` | একসাথে কয়টা সংযোগ। local database-এ `1`, আসল PostgreSQL-এ `10` | `1` |
| `LOCAL_DB_NAME` | local database-এর নাম | `alvas` |
| `REDIS_URL` | খালি রাখলে Redis ছাড়াই চলে | খালি |
| `JWT_SECRET` | login-এর গোপন key | নতুন করে বানানো |
| `ENCRYPTION_KEY` | channel আর courier-এর key লুকিয়ে রাখার key। **পরে বদলালে আগে জমা রাখা key আর পড়া যাবে না** | নতুন করে বানানো |

**চাইলে দেবেন** (না দিলেও demo চলে):

| নাম | দিলে কী হয় |
|---|---|
| `ANTHROPIC_API_KEY` | Claude আসল উত্তর দেয়; না দিলে নিয়মভিত্তিক demo উত্তর |
| `OPENAI_API_KEY` বা `DEEPGRAM_API_KEY` | ভয়েস মেসেজ লেখায় রূপান্তর |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | password reset আর invite-এর email যায় (নিচে দেখুন) |
| `CHANNELS_LIVE=true` | আসল customer-এর কাছে message আর post যায়। **local-এ `false` রাখুন** |
| `COURIER_MODE`, `PAYMENT_MODE`, `ADS_MODE` = `live` | আসল courier, payment আর বিজ্ঞাপনের account |
| `META_APP_ID`, `X_CLIENT_ID` ইত্যাদি | এক click-এ platform জোড়ার Connect বাটন |

**Email চালু করা (Gmail দিয়ে)**

1. Google account-এ 2-Step Verification চালু করুন।
2. https://myaccount.google.com/apppasswords থেকে একটা App password নিন (১৬ অক্ষর)। সাধারণ Gmail password কাজ করবে না।
3. `backend/.env`-এ বসান:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=your-address@gmail.com
   SMTP_PASS=your-app-password
   MAIL_FROM="Dakghor <your-address@gmail.com>"
   ```
4. `backend` folder-এ `npm run email:test -- your-address@gmail.com` চালিয়ে দেখুন email আসে কিনা।

Brevo, Amazon SES বা নিজের domain-এর SMTP-ও একইভাবে বসে। আসল দোকানের জন্য নিজের domain ভালো, কারণ Gmail-এ দিনে পাঠানোর সীমা আছে।

**`frontend/.env.local`**

| নাম | কী |
|---|---|
| `NEXT_PUBLIC_API_URL` | backend-এর ঠিকানা |
| `NEXT_PUBLIC_SITE_URL` | এই site-এর ঠিকানা; SEO (canonical, sitemap) আর dev port এখান থেকে আসে |
| `NEXT_PUBLIC_SHOW_DEMO_LOGIN` | `true` হলে login পাতায় demo login দেখায়। আসল site-এ মুছে দিন |

`.env` বদলালে `Ctrl+C` দিয়ে বন্ধ করে আবার `npm run dev` চালান।

## ৬. নতুন code নামানোর পর

```bash
git pull
npm run setup     # নতুন package আর table যোগ করে, আপনার data রাখে
npm run dev
```

Setup-এর আগে `npm run dev` বন্ধ রাখুন।

## ৭. অন্য database

**Docker** (PostgreSQL আর Redis):

```bash
npm run setup -- --docker
```

পরেরবার computer চালু করে `npm run dev`-এর আগে: `cd backend` তারপর `docker compose up -d postgres redis`।

**নিজের PostgreSQL** (যেমন Neon বা Supabase):

```bash
npm run setup -- --database="postgresql://user:password@host:5432/dbname"
```

এগুলো শুধু প্রথমবার কাজ করে, যখন `backend/.env` নেই। পরে বদলাতে `backend/.env`-এ `DATABASE_URL` আর `DATABASE_POOL_MAX` বদলান।

## ৮. অন্যান্য command

| Command | কাজ |
|---|---|
| `npm run setup -- --reseed` | demo দোকান আগের মতো করে। **ওই দোকানের সব বদল মুছে যায়** |
| `npm run setup -- --no-seed` | demo data ছাড়া |
| `npm run setup -- --api-port=4100 --web-port=3100 --db-name=alvas2` | অন্য port-এ, যেমন একই computer-এ দ্বিতীয় copy |
| `npm run check` | type আর lint পরীক্ষা |
| `npm test` | backend-এর automated test। আলাদা `alvas-test` database-এ চলে, আপনার data বদলায় না |
| `npm run build` | production build |
| `npm run db:studio` | browser-এ database দেখা (আগে `npm run dev` বন্ধ করুন, তবে database চালু থাকতে হবে) |

## ৯. সমস্যা হলে

| যা দেখায় | যা করবেন |
|---|---|
| `Port 3000 is already in use` (বা 4000) | অন্য terminal-এ প্রজেক্ট চলছে, সেটা `Ctrl+C` দিয়ে বন্ধ করুন। খুঁজে না পেলে Windows-এ `netstat -ano \| findstr :3000` লিখে শেষের সংখ্যাটা (PID) নিন, তারপর `taskkill /PID <সংখ্যা> /F` |
| `This copy isn't set up yet` | `npm run setup` চালান |
| `Node.js 22 or newer is needed` | নতুন Node.js install করে VS Code বন্ধ করে আবার খুলুন |
| PowerShell-এ `running scripts is disabled on this system` | terminal-এর `+`-এর পাশের তীর থেকে **Command Prompt** বেছে নিন |
| `No database answers` | `npm run setup` আবার চালান। Docker হলে Docker Desktop চালু আছে কিনা দেখুন |
| Login পাতা server পায় না | `http://localhost:4000/health` খুলে দেখুন `"ok":true` আসে কিনা। না এলে terminal-এর লাল লেখাটা পড়ুন |
| Windows-এ `EPERM: operation not permitted, rename ... .next` | পাতা reload করুন। বারবার হলে `npm run dev` বন্ধ করে `frontend/.next` folder মুছে আবার চালান |
| Install মাঝপথে থেমে গেছে | internet দেখে আবার `npm run setup` |
| Password reset বা invite-এর email আসে না | `.env`-এ SMTP বসানো নেই হলে reset link terminal-এ আসে, invite link পাতাতেই দেখায়। বসানো থাকলে `backend`-এ `npm run email:test -- আপনার@ঠিকানা` চালান, কারণটা লিখে দেবে |

## ১০. আসল server-এ দেওয়ার আগে

1. **Backend:** `backend` folder-এ `docker compose up -d --build` (API, worker, PostgreSQL, Redis)। অথবা যেকোনো Node host-এ `npm ci`, `npm run build`, `npx prisma migrate deploy`, `npm start`।
2. **Frontend:** Vercel-এ repo দিয়ে **Root Directory** হিসেবে `frontend` বেছে নিন। অথবা `frontend` folder-এ `npm ci`, `npm run build`, `npm start`।
3. নতুন `JWT_SECRET` আর `ENCRYPTION_KEY` দিন, `NODE_ENV=production` দিন। `PUBLIC_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `NEXT_PUBLIC_API_URL` আর `NEXT_PUBLIC_SITE_URL`-এ আসল `https://` ঠিকানা দিন। `NEXT_PUBLIC_` মানগুলো build-এর **আগে** দিতে হয়।
4. SMTP বসান, না হলে কেউ password ভুললে নিজে ঠিক করতে পারবে না (production-এ link log-এ লেখা হয় না)।
5. `NEXT_PUBLIC_SHOW_DEMO_LOGIN` মুছে দিন আর demo data (seed) চালাবেন না।
6. সব যাচাই হলে তবেই `CHANNELS_LIVE=true` আর বাকি `live` mode।
