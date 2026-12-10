# Alva (ডাকঘর) — সোশ্যাল ইনবক্স ও AI অটো-রিপ্লাই প্ল্যাটফর্ম

বাংলাদেশের অনলাইন বিক্রেতাদের জন্য একটি SaaS: Messenger, Instagram, WhatsApp, Telegram আর ওয়েবসাইট চ্যাটের সব মেসেজ ও কমেন্ট এক জায়গায়, AI নিজে উত্তর দেয়, অর্ডার নেয় আর Steadfast কুরিয়ার বুক করে।

## ফোল্ডার

| ফোল্ডার | কী আছে |
|---|---|
| `backend/` | Node.js 22 + TypeScript + Fastify 5 + Prisma 7 + PostgreSQL + Redis (BullMQ) + Socket.IO। বিস্তারিত `backend/README.md` এ। |
| `frontend/` | ডিজাইন সিস্টেম আর প্রোটোটাইপ (`frontend/prototype`), এখন সরাসরি ব্যাকএন্ডের API থেকে লাইভ ডেটা দেখায়। |

## লোকালি চালানো

```bash
# ১. ব্যাকএন্ড
cd backend
cp .env.example .env          # DATABASE_URL, JWT সিক্রেট ইত্যাদি বসান
docker compose up -d db redis # অথবা নিজের PostgreSQL ও Redis
npm install
npx prisma migrate deploy
npx prisma db seed            # ডেমো ডেটা
npm run dev                   # http://localhost:4000 , API ডক: /docs

# ২. ফ্রন্টএন্ড (আরেকটা টার্মিনালে)
cd frontend/prototype
python3 -m http.server 4173   # http://localhost:4173
```

ডেমো লগইন: `ayesha@example.com` / `password123`

## ফ্রন্টএন্ড আর ব্যাকএন্ড কীভাবে জোড়া

- `frontend/prototype/index.html` এ `window.DAKGHOR_API` দিয়ে ব্যাকএন্ডের ঠিকানা ঠিক করা হয় (ডিফল্ট `http://localhost:4000`)।
- `frontend/prototype/api.js` লগইন করে, টোকেন রাখে, সব ডেটা `/api/v1` থেকে এনে প্রোটোটাইপের আকারে সাজায়, আর Socket.IO দিয়ে নতুন মেসেজ এলে পাতা নিজে থেকে আপডেট করে।
- ইনবক্সে রিপ্লাই পাঠানো, AI চালু/বন্ধ, অ্যাসাইন, নোট, ইনসাইট, কমেন্ট হাইড/রিপ্লাই/লিড, লিডের ধাপ বদলানো, কুরিয়ার বুকিং, ইনভয়েস, CSV এক্সপোর্ট, AI সেটিংস সেভ আর প্লেগ্রাউন্ড — সবই আসল API কল করে।
- অন্য ডোমেইন থেকে ফ্রন্টএন্ড চালালে ব্যাকএন্ডের `.env` এ `CORS_ORIGINS` এ সেই ঠিকানা যোগ করুন।

## AI

`ANTHROPIC_API_KEY` দিলে Claude (`claude-opus-5-5`) উত্তর দেয়; না দিলে একটি নিয়মভিত্তিক মক AI চলে, যাতে চাবি ছাড়াই সব টেস্ট করা যায়।
