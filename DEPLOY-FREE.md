# Card ছাড়া free hosting (test-এর জন্য)

তিনটা free service মিলিয়ে, কোনো card লাগে না:

| কাজ | Service | Free-তে কত |
|---|---|---|
| Database + ছবি | **Supabase** | database ০.৫ GB, ছবি ১ GB |
| API (server) | **Render** | ৫১২ MB RAM, কেউ না ঢুকলে ১৫ মিনিটে ঘুমায় |
| Panel (website) | **Vercel** | যথেষ্ট |
| জাগিয়ে রাখা | **UptimeRobot** | প্রতি ৫ মিনিটে ping |

পরে টাকা দিয়ে server কিনলে `DEPLOY.md` অনুযায়ী এক command-এ চলে যাবে; Supabase database থেকে `pg_dump` দিয়ে সব data নিয়ে যাওয়া যায়।

সব জায়গায় **GitHub দিয়ে sign in** করুন (NEXTGENALVA2 account), তাহলে repo খুঁজে পেতে সুবিধা।

---

## ১. Supabase: database আর ছবির জায়গা

1. https://supabase.com → **Start your project** → GitHub দিয়ে sign in।
2. **New project**:
   - Name: `dakghor`
   - Database Password: **Generate a password** চাপুন, তারপর কপি করে নিজের কাছে নিরাপদে রাখুন (Notepad-এ নয়, password manager বা কাগজে)।
   - Region: **Southeast Asia (Singapore)** বা **Central EU (Frankfurt)**; Render-এর `render.yaml`-এর region একই জায়গায় রাখুন।
3. Project তৈরি হলে উপরে **Connect** → **Session pooler** অংশের link কপি করুন। দেখতে এরকম:
   `postgresql://postgres.abcd1234:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`
   `[YOUR-PASSWORD]` জায়গায় আপনার database password বসান। এটাই **DATABASE_URL**।
4. বাঁ দিকে **Storage** → **New bucket** → নাম `media` → **Public bucket** চালু → Create।
5. Storage → **Settings** (S3 Connection অংশ):
   - **Endpoint** কপি করুন → এটা **S3_ENDPOINT** (যেমন `https://abcd1234.storage.supabase.co/storage/v1/s3`)
   - **Region** কপি করুন → **S3_REGION** (যেমন `ap-southeast-1`)
   - **New access key** → **S3_ACCESS_KEY_ID** আর **S3_SECRET_ACCESS_KEY** (secret একবারই দেখায়, তখনই কপি করুন)
6. **S3_PUBLIC_URL** হবে: `https://abcd1234.supabase.co/storage/v1/object/public/media`
   (`abcd1234` = আপনার project-এর ID, browser-এর address bar-এ দেখা যায়)

## ২. Render: API

1. https://render.com → GitHub দিয়ে sign up।
2. **New** → **Blueprint** → `NEXTGENALVA2/Alvas` repo বাছুন → Render নিজে `render.yaml` পড়বে।
3. যে ঘরগুলো চাইবে সেগুলো পূরণ করুন:
   - `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`: ধাপ ১ থেকে
   - `PUBLIC_URL`: `https://dakghor-api.onrender.com` (নাম আলাদা হলে Render যেটা দেখায়)
   - `FRONTEND_URL` আর `CORS_ORIGINS`: ধাপ ৩-এর Vercel link (আগে না জানলে `https://dakghor.vercel.app` দিন, পরে বদলানো যায়)
4. **Apply**। প্রথম build ৫-১০ মিনিট। শেষে `https://dakghor-api.onrender.com/health` খুললে `{"ok":true,...}` দেখাবে। Database-এর table নিজে থেকেই তৈরি হয়।

`JWT_SECRET` আর `ENCRYPTION_KEY` Render নিজে বানায়; এগুলো বদলাবেন না, বদলালে সংরক্ষিত Facebook/courier login আর খোলা যাবে না।

## ৩. Vercel: Panel

1. https://vercel.com → GitHub দিয়ে sign up (Hobby plan)।
2. **Add New → Project** → `Alvas` repo → **Import**।
3. **Root Directory**: `frontend` বাছুন।
4. **Environment Variables**:

   | Name | Value |
   |---|---|
   | `API_PROXY_TARGET` | `https://dakghor-api.onrender.com` |
   | `NEXT_PUBLIC_API_URL` | আপনার Vercel link, যেমন `https://dakghor.vercel.app` |
   | `NEXT_PUBLIC_SITE_URL` | একই Vercel link |
   | `NEXT_PUBLIC_UPLOAD_URL` | `https://dakghor-api.onrender.com` |

   (Panel নিজের ঠিকানা দিয়েই API ডাকে, তাই login cookie ঠিক থাকে; শুধু ছবি upload সরাসরি Render-এ যায়।)
5. **Deploy**। Link পেলে Render-এ `FRONTEND_URL` আর `CORS_ORIGINS` সেই link দিয়ে মিলিয়ে নিন (Render → Environment → Save, নিজে আবার চালু হবে)।
6. Link খুলে **sign up** করুন: সেই login দোকানের মালিক।

## ৪. UptimeRobot: server ঘুমাতে না দেওয়া

Render free server ১৫ মিনিট চুপ থাকলে ঘুমায়, তখন সময় ধরা post যায় না। প্রতি ৫ মিনিটে ডাকলে সারাক্ষণ জেগে থাকে (মাসে ৭৫০ ঘণ্টা free, একটা server-এর জন্য পুরো মাস চলে)।

1. https://uptimerobot.com → free sign up।
2. **Add New Monitor** → HTTP(s) → URL: `https://dakghor-api.onrender.com/health` → Interval **5 minutes** → Create।

এতে Supabase-ও সক্রিয় থাকে (এক সপ্তাহ চুপ থাকলে free project থেমে যায়)।

## API key বসানো (AI, email, Facebook)

Chat-এ কখনো দেবেন না। Render → `dakghor-api` → **Environment** → **Add Environment Variable**:
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` ... → **Save**।

## জানা সীমাবদ্ধতা

- Server ঘুমিয়ে গেলে প্রথম request-এ ১ মিনিট দেরি হতে পারে (UptimeRobot থাকলে সাধারণত হয় না)।
- ছবি মোট ১ GB, তাই দোকান প্রতি সীমা ২০০ MB রাখা আছে (`STORAGE_LIMIT_MB`)।
- Vercel Hobby নিয়মে অবাণিজ্যিক; আসল বিক্রি শুরুর আগে টাকার hosting-এ সরান।
- ভিডিও বানানো (FFmpeg) ৫১২ MB RAM-এ কষ্ট হবে; সেটা টাকার server-এ ঠিকমতো চলবে।

## টাকার server-এ সরানো

```bash
pg_dump "<Supabase DATABASE_URL>" -Fc -f dakghor.dump        # সব data
```
নতুন server-এ `DEPLOY.md`-এর install, তারপর `pg_restore` দিয়ে বসান। ছবি Supabase-এই থাকতে পারে (`STORAGE_DRIVER=s3` রেখে দিন), বা পরে Cloudflare R2-তে নিন।
