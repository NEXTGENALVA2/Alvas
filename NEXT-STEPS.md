# Dakghor: পরের কাজগুলো, একটার পর একটা

✅ = হয়ে গেছে · 👤 = আপনার কাজ · 🤖 = Claude-এর কাজ

যে ধাপে key বা password লাগে, সেটা কখনো chat-এ নয়: Render → Environment-এ নিজে বসাবেন।

---

## ধাপ ১: Free hosting চালু করা 👤

নির্দেশিকা: `DEPLOY-FREE.md`

- [ ] ১.১ Supabase: project খোলা (Singapore), database link কপি
- [ ] ১.২ Supabase: `media` নামে Public bucket, S3 key বানানো
- [ ] ১.৩ Render: New → Blueprint → repo, ঘরগুলো পূরণ → `/health` খুলে `ok` দেখা
- [ ] ১.৪ Vercel: repo import, Root = `frontend`, ৪টা ঘর পূরণ
- [ ] ১.৫ Render-এ `FRONTEND_URL` আর `CORS_ORIGINS` = Vercel link
- [ ] ১.৬ UptimeRobot: `/health`-এ ৫ মিনিটের monitor
- [ ] ১.৭ Vercel link খুলে sign up (দোকানের মালিক), একটা ছবি upload করে দেখা
- [ ] ১.৮ কোথাও আটকালে: screen-এ কী লেখা আছে Claude-কে বলা

## ধাপ ২: Email (password reset, staff invite) 👤

নির্দেশিকা: `SETUP.md`-এর Gmail অংশ

- [ ] ২.১ Gmail-এ 2-Step Verification চালু
- [ ] ২.২ Google Account → App passwords → নতুন password
- [ ] ২.৩ Render → Environment: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`
- [ ] ২.৪ "Forgot password" দিয়ে নিজের email-এ পরীক্ষা

## ধাপ ৩: আইনি পাতা (Meta review-এর আগে বাধ্যতামূলক) 🤖

- [ ] ৩.১ Privacy Policy পাতা (`/privacy`)
- [ ] ৩.২ Terms of Service পাতা (`/terms`)
- [ ] ৩.৩ Data deletion পাতা + Meta-র data deletion callback
- [ ] ৩.৪ 👤 লেখাগুলো পড়ে দেখা: দোকানের নাম, ঠিকানা, যোগাযোগের email ঠিক আছে কিনা

## ধাপ ৪: Facebook আর Instagram (post, message, comment) 👤 + 🤖

এটাই সবচেয়ে সময়ের কাজ (Meta-র উত্তর পেতে কয়েক দিন থেকে কয়েক সপ্তাহ), তাই আগেভাগে শুরু করুন।

- [ ] ৪.১ https://developers.facebook.com → Get Started → developer account (নিজের Facebook দিয়ে)
- [ ] ৪.২ https://business.facebook.com → Business Portfolio খোলা (যদি না থাকে)
- [ ] ৪.৩ Business verification শুরু: trade license / দোকানের কাগজ, ঠিকানা, ফোন (সময় লাগে, তাই আগে)
- [ ] ৪.৪ My Apps → Create App → Use case: "Other" → Type: **Business** → Business Portfolio যুক্ত করা
- [ ] ৪.৫ App-এ যোগ করা: **Facebook Login for Business**, **Messenger**, **Instagram** (Instagram API with Facebook Login), **Webhooks**
- [ ] ৪.৬ App settings → Basic: Privacy Policy URL, Terms URL, Data deletion URL (ধাপ ৩-এর link), App icon, Category
- [ ] ৪.৭ Facebook Login → Valid OAuth Redirect URI:
      `https://<Render-link>/api/v1/channels/oauth/MESSENGER/callback`
      `https://<Render-link>/api/v1/channels/oauth/INSTAGRAM/callback`
- [ ] ৪.৮ Webhooks: Callback URL `https://<Render-link>/api/v1/webhooks/meta`, Verify token = নিজের বানানো একটা শব্দ
- [ ] ৪.৯ Render → Environment: `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` (৪.৮-এর শব্দ), তারপর `CHANNELS_LIVE=true`
- [ ] ৪.১০ Development mode-এ নিজের page যুক্ত করে test: post, message, comment (নিজের account দিয়ে review ছাড়াই চলে)
- [ ] ৪.১১ App Review → এই permission-গুলো চাওয়া, প্রতিটার জন্য কেন লাগে লেখা আর screen recording:
      `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`,
      `pages_read_user_content`, `pages_manage_engagement`, `instagram_basic`, `instagram_content_publish`,
      `instagram_manage_messages`, `instagram_manage_comments`, `business_management`
- [ ] ৪.১২ 🤖 Claude: review-এর জন্য প্রতিটা permission-এর ব্যাখ্যা আর recording-এর script লিখে দেবে
- [ ] ৪.১৩ Approve হলে App → **Live** mode। এখন অন্য দোকানও নিজের page যুক্ত করতে পারবে।

## ধাপ ৫: অন্য platform (দরকার অনুযায়ী, একটা একটা করে) 👤

সহজ থেকে কঠিন:

- [ ] ৫.১ Telegram: @BotFather → bot বানানো → token panel-এ (review লাগে না)
- [ ] ৫.২ Bluesky: Settings → App passwords → panel-এ (review লাগে না)
- [ ] ৫.৩ Mastodon / Discord / Tumblr: নিজের account-এর token (review লাগে না)
- [ ] ৫.৪ Threads: Meta app-এই Threads API যোগ (ধাপ ৪-এর app)
- [ ] ৫.৫ LinkedIn: developer app + "Share on LinkedIn" product
- [ ] ৫.৬ Pinterest: developer app → প্রথমে Trial access, পরে Standard access চাওয়া
- [ ] ৫.৭ YouTube: Google Cloud project → YouTube Data API → OAuth consent screen → verification
- [ ] ৫.৮ TikTok: developer app → Content Posting API → audit (audit ছাড়া post "private" হয়)
- [ ] ৫.৯ X: developer account; free plan-এ মাসে post-এর সংখ্যা সীমিত, বেশি লাগলে paid plan
- [ ] ৫.১০ Google Business Profile: API access-এর আবেদন (Google অনুমোদন দেয় বেছে)

প্রতিটার বিস্তারিত ধাপ শুরু করার সময় Claude-কে বললে লিখে দেবে।

## ধাপ ৬: Claude-এর বাকি তৈরির কাজ 🤖

- [ ] ৬.১ ছবি → music সহ Shorts/Reels video (FFmpeg, বিনামূল্যে)
- [ ] ৬.২ 👤 Music তালিকা শুনে বাছাই (বিনামূল্যে ব্যবহারযোগ্য CC0 গান; দোকান নিজের গানও দিতে পারবে)
- [ ] ৬.৩ "ChatGPT / Flow-এ খুলুন" বোতাম: prompt কপি হবে, বানানো ছবি/video টেনে এনে বসানো
- [ ] ৬.৪ AI ছবি: প্রথমে free (Cloudflare Workers AI), পরে paid (Imagen / OpenAI)
- [ ] ৬.৫ AI video (Veo): credit দিয়ে
- [ ] ৬.৬ Credit ব্যবস্থা: package অনুযায়ী মাসিক credit, panel থেকে credit কেনা, দোকানের নিজের API key (encrypted)
- [ ] ৬.৭ 👤 সিদ্ধান্ত: কোন package-এ কত AI ছবি / video, দাম কত (আপাতত নমুনা সংখ্যা থাকবে, পরে panel থেকে বদলানো যাবে)

## ধাপ ৭: AI key (যখন demo থেকে আসল চাই) 👤

- [ ] ৭.১ https://console.anthropic.com → API key → Render-এ `ANTHROPIC_API_KEY` (caption, message-এর উত্তর)
- [ ] ৭.২ https://platform.openai.com → API key → `OPENAI_API_KEY` (ভয়েস থেকে লেখা)
- [ ] ৭.৩ (ধাপ ৬.৪-এর পর) Cloudflare account → Workers AI token (free ছবি)

এগুলোতে টাকা লাগে (Anthropic/OpenAI), তাই card ঠিক হলে।

## ধাপ ৮: Courier আর payment 👤

- [ ] ৮.১ Steadfast / Pathao / RedX merchant account → API key → panel-এর Settings-এ
- [ ] ৮.২ bKash / Nagad merchant (payment gateway) → key → panel-এ

## ধাপ ৯: আসল launch-এর আগে 👤 + 🤖

- [ ] ৯.১ কাজ করে এমন একটা dollar card (bank-এর dual currency বা virtual card, অন্তত কিছু ব্যালেন্স সহ)
- [ ] ৯.২ Domain কেনা (যেমন `dakghor.com`)
- [ ] ৯.৩ টাকার server কেনা (যেমন Hetzner, মাসে প্রায় €৫-৭) → 🤖 Claude `DEPLOY.md` দিয়ে তুলবে, Supabase থেকে data সরাবে
- [ ] ৯.৪ Meta, Google ইত্যাদিতে link নতুন domain-এ বদলানো
- [ ] ৯.৫ ছবির জন্য Cloudflare R2 (card লাগে) বা Supabase-ই রাখা
- [ ] ৯.৬ 🤖 শেষ পরীক্ষা: সব পাতা, মোবাইল, নিরাপত্তা
