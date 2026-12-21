# Dakghor ইন্টারনেটে তোলা (বিনামূল্যে, পরে সহজে বদলানো যায়)

পুরো app (database, API, panel, https) একটা server-এ Docker দিয়ে চলে। নিচের ফাইলগুলো `deploy/` ফোল্ডারে আছে:

| ফাইল | কাজ |
|---|---|
| `install.sh` | নতুন Ubuntu server-এ এক command-এ সব বসায়: Docker, গোপন key, https, রোজ backup |
| `update.sh` | GitHub থেকে নতুন code এনে আবার চালু করে (আগে backup নেয়) |
| `backup.sh` | database + ছবি + settings এক ফাইলে (প্রতিদিন রাত ৩টায় নিজে চলে, ১৪ দিন রাখে) |
| `restore.sh` | backup ফাইল নতুন server-এ বসায় |

একই ফাইল Oracle-এর free server-এ চলে, পরে টাকা দিয়ে কেনা যেকোনো server-এ (Hetzner, DigitalOcean, Contabo, AWS Lightsail...) একইভাবে চলবে।

## কেন Oracle Cloud Always Free

- সবসময় চালু থাকে। Render-এর free plan ১৫ মিনিট পর ঘুমিয়ে যায়, তখন সময় ধরা post যায় না, Facebook-এর message আসতে দেরি হয়।
- ARM server, ২৪ GB পর্যন্ত RAM আর ২০০ GB disk (কিছু খবর বলছে নতুন account-এ এখন ২ core / ১২ GB; তাতেও যথেষ্ট)।
- ছবি server-এর disk-এই থাকে, আলাদা storage লাগে না।
- ঘাটতি: sign up-এ একটা card লাগে যাচাইয়ের জন্য (টাকা কাটে না)। বাংলাদেশি কিছু card বাতিল হয়; তখন নিচের "Plan B" দেখুন।

## ১. Account খোলা (আপনি নিজে করবেন)

1. https://signup.cloud.oracle.com এ যান, email দিয়ে sign up।
2. **Home Region** বাছুন: `Singapore` বা `India South (Hyderabad)` / `India West (Mumbai)` (বাংলাদেশের কাছে, দ্রুত)। এটা পরে বদলানো যায় না।
3. Card দিয়ে যাচাই করুন। Account **"Always Free"** থাকে, upgrade না করলে কখনো টাকা কাটবে না।

## ২. Server বানানো

1. Console → ☰ → **Compute → Instances → Create instance**।
2. Name: `dakghor`।
3. **Image**: Change image → **Canonical Ubuntu 24.04**।
4. **Shape**: Change shape → **Ampere** → `VM.Standard.A1.Flex` → OCPU **4**, Memory **24 GB** (না দিলে 2 আর 12)। পাশে "Always Free-eligible" লেখা থাকবে।
   - "Out of capacity" এলে কিছুক্ষণ পর আবার চেষ্টা করুন, বা OCPU 2 / 12 GB দিন।
5. **Add SSH keys** → "Paste public keys" → নিচের লাইনটা বসান (এটা শুধু তালা, চাবি নয়, শেয়ার করা নিরাপদ):
   ```
   ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsguoX3AmZpMfmLjWXwXUPcUOqGsoiVmYBqwgobtcJH dakghor-deploy
   ```
6. **Boot volume**: "Specify a custom boot volume size" → **100 GB** (free-তে ২০০ GB পর্যন্ত)।
7. **Create**। কয়েক মিনিটে চালু হবে, তখন **Public IP address** দেখা যাবে।

## ৩. Port খোলা

Instance → **Subnet** link → **Security Lists** → Default → **Add Ingress Rules**:

| Source CIDR | Protocol | Destination port |
|---|---|---|
| `0.0.0.0/0` | TCP | `80,443` |
| `0.0.0.0/0` | UDP | `443` |

## ৪. Install

Public IP-টা Claude-কে দিন, বাকিটা Claude করবে। নিজে করতে চাইলে:

```bash
ssh -i ~/.ssh/dakghor_server ubuntu@<IP>
curl -fsSL https://raw.githubusercontent.com/NEXTGENALVA2/Alvas/main/deploy/install.sh | sudo bash
```

শেষে একটা link দেখাবে, যেমন `https://140-238-1-2.sslip.io`। এটাই আপনার site (free https)। খুলে sign up করুন, সেই login দোকানের মালিক হবে।

## ৫. API key আর password বসানো

এগুলো কখনো chat-এ দেবেন না। Server-এ নিজে বসান:

```bash
ssh -i ~/.ssh/dakghor_server ubuntu@<IP>
sudo nano /opt/dakghor/deploy/.env       # ANTHROPIC_API_KEY=..., SMTP_PASS=... ইত্যাদির আগের # মুছে মান বসান
sudo bash /opt/dakghor/deploy/update.sh
```

`deploy/.env`-এ server নিজের গোপন key (`JWT_SECRET`, `ENCRYPTION_KEY`) বানিয়ে রাখে। এগুলো হারালে সংরক্ষিত Facebook/courier login আর খোলা যাবে না, তাই backup ফাইলেও এগুলো থাকে।

## নিজের domain (পরে)

1. Domain কিনুন (যেমন Namecheap / Porkbun / Cloudflare)। DNS-এ `A` record: `app` → server-এর IP।
2. `deploy/.env`-এ `DOMAIN=app.your-shop.com` লিখে `sudo bash update.sh`। Caddy নিজে নতুন https certificate নেবে।
3. Meta developer app-এ redirect/webhook link নতুন domain দিয়ে বদলান।

## টাকা দিয়ে কেনা server-এ যাওয়া

1. পুরোনো server: `sudo bash /opt/dakghor/deploy/backup.sh` → `/opt/dakghor/backups/` থেকে সবচেয়ে নতুন ফাইল নামান:
   `scp -i ~/.ssh/dakghor_server ubuntu@<IP>:/opt/dakghor/backups/dakghor-*.tar.gz .`
2. নতুন server (Ubuntu): ধাপ ৪-এর install command।
3. ফাইল তুলে দিন আর restore:
   `scp backup.tar.gz root@<NEW-IP>:/root/` তারপর `sudo bash /opt/dakghor/deploy/restore.sh /root/backup.tar.gz`
4. Domain-এর `A` record নতুন IP-তে বদলান। ব্যস, সব দোকান, order, ছবি আর login আগের মতো।

পরামর্শ: ১০০-২০০ দোকান হলে Hetzner CAX21 (ARM, ৪ core / ৮ GB, মাসে প্রায় €৭) বা সমান কিছু; তখন ছবির জন্য Cloudflare R2 (`STORAGE_DRIVER=s3`) আর আলাদা worker চালু করা যায়।

## Plan B: Oracle card নিল না

নিজের কম্পিউটারে চালিয়ে **Cloudflare Tunnel** দিয়ে বাইরে খোলা (বিনামূল্যে, https সহ)। কম্পিউটার চালু থাকলে site চলে, শুধু test-এর জন্য ভালো। Claude-কে বললে এটাও সাজিয়ে দেবে।

## কিছু কাজ না করলে

```bash
cd /opt/dakghor/deploy
sudo docker compose ps                  # কোনটা চলছে
sudo docker compose logs --tail 80 api  # API-র লেখা
sudo docker compose restart             # আবার চালু
```
