/**
 * Demo data matching the frontend prototype (design/prototype/data.js).
 * Every name, number and phone is a sample, not a customer.
 * Sign in: ayesha@example.com / password123
 */
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.ts";
import { encrypt, encryptJson } from "../src/lib/crypto.ts";
import { detectLang } from "../src/lib/lang.ts";
import type { ChannelType, OrderStatus, SenderType } from "../src/generated/prisma/enums.ts";

const SLUG = "example-gadget-house";
const now = Date.now();
const today = (hhmm: string, daysAgo = 0) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(now - daysAgo * 86400_000);
  // Times in the prototype are Dhaka time (UTC+6).
  d.setUTCHours(h - 6, m, 0, 0);
  return d > new Date() ? new Date(d.getTime() - 86400_000) : d;
};

async function main() {
  await prisma.workspace.deleteMany({ where: { slug: SLUG } });
  const hash = await bcrypt.hash("password123", 10);
  const users = await Promise.all(
    [
      ["Ayesha Karim", "ayesha@example.com"],
      ["Rahat Hossain", "rahat@example.com"],
      ["Mitu Das", "mitu@example.com"],
    ].map(([name, email]) => prisma.user.upsert({ where: { email }, create: { name, email, passwordHash: hash }, update: { name, passwordHash: hash } })),
  );
  const [ayesha, rahat] = users;

  const ws = await prisma.workspace.create({
    data: {
      name: "Example Gadget House",
      place: "Motalib Plaza, Dhaka",
      slug: SLUG,
      memberships: { create: [{ userId: ayesha.id, role: "OWNER" }, { userId: rahat.id, role: "AGENT" }, { userId: users[2].id, role: "AGENT" }] },
      aiSettings: { create: { tone: "PLAIN", signOff: "Team Example Gadget House", monthlyCreditLimit: 10000 } },
      deliveryZones: {
        create: [
          { name: "Inside Dhaka", chargePaisa: 6000, days: "1 to 2 days", keywords: ["dhaka", "ঢাকা", "mirpur", "মিরপুর", "uttara", "dhanmondi", "gulshan", "banani", "mohammadpur", "bashundhara", "badda"] },
          { name: "Outside Dhaka", chargePaisa: 12000, days: "2 to 3 days", keywords: [], isDefault: true },
        ],
      },
    },
  });
  const W = ws.id;

  // Usage so the sidebar meter shows 6,200 of 10,000 like the prototype.
  await prisma.usageRecord.create({ data: { workspaceId: W, period: new Date().toISOString().slice(0, 7), aiCredits: 6200, messages: 0 } });
  await prisma.courierAccount.create({ data: { workspaceId: W, provider: "steadfast", isDefault: true, credentialsEnc: encryptJson({ apiKey: "demo-key", secretKey: "demo-secret", webhookToken: "demo-webhook-token" }) } });

  const channels: Record<string, { id: string; type: ChannelType }> = {};
  for (const [key, type, name, externalId] of [
    ["messenger", "MESSENGER", "Example Gadget House", "demo_page_1001"],
    ["instagram", "INSTAGRAM", "@examplegadgethouse", "demo_ig_1001"],
    ["whatsapp", "WHATSAPP", "+880 1700-000900", "demo_wa_1001"],
    ["telegram", "TELEGRAM", "@ExampleGadgetBot", "demo_tg_1001"],
    ["web", "WEB", "examplegadget.com.bd", "demo_web_1001"],
  ] as const) {
    const c = await prisma.channel.create({
      data: { workspaceId: W, type, name, externalId, accessTokenEnc: type === "WEB" ? null : encrypt("demo-token"), secretEnc: type === "TELEGRAM" ? encrypt("demo-secret") : null, publicKey: type === "WEB" ? "wk_demo_example_gadget" : null },
    });
    channels[key] = { id: c.id, type };
  }

  const products: Record<string, string> = {};
  for (const [sku, name, price, stock] of [
    ["PB-20K", "Power bank 20000mAh, 22.5W", 2450, 38],
    ["TWS-PRO", "Wireless earbuds Pro", 1850, 12],
    ["GAN-65", "GaN charger 65W, 3 ports", 1650, 4],
    ["CBL-C1", "Type-C cable, 1 m braided", 350, 140],
    ["WCH-S2", "Smart watch S2", 3200, 0],
  ] as const) {
    const p = await prisma.product.create({ data: { workspaceId: W, sku, name, pricePaisa: price * 100, stock } });
    products[name] = p.id;
  }
  const earbuds = products["Wireless earbuds Pro"];
  await prisma.productVariant.createMany({ data: [{ productId: earbuds, name: "Black", stock: 0 }, { productId: earbuds, name: "White", stock: 12 }] });

  // ---- conversations ----
  type M = { from: SenderType; text: string; at: Date; latency?: number; by?: string; ad?: string };
  const convs: {
    key: string; name: string; channel: string; label: "CUSTOMER" | "LEAD" | "ORDER"; unread: number; awaiting: boolean; ai: boolean; window?: number | "closed";
    contact: { phone?: string; source: string; first: Date; address: string }; insight: string; handoff?: string; messages: M[];
  }[] = [
    {
      key: "c1", name: "Rafiqul Islam", channel: "messenger", label: "ORDER", unread: 0, awaiting: false, ai: true,
      contact: { phone: "01700-000142", source: "Facebook ad, power bank", first: today("10:31"), address: "House 12, Road 5, Mirpur 10, Dhaka" },
      insight: "Bought within 11 minutes of asking the price. Prefers Bangla and cash on delivery. Likely to come back for a cable or a charger.",
      messages: [
        { from: "CUSTOMER", text: "এই পাওয়ার ব্যাংকটার দাম কত?", at: today("10:31"), ad: "Power bank 20000mAh, 22.5W" },
        { from: "AI", text: "আসসালামু আলাইকুম! Power bank 20000mAh (22.5W) এর দাম ৳২,৪৫০। ঢাকার ভিতরে ডেলিভারি চার্জ ৳৬০, ক্যাশ অন ডেলিভারি আছে। অর্ডার করবেন?", at: today("10:31"), latency: 1200 },
        { from: "CUSTOMER", text: "হ্যাঁ, পাঠিয়ে দিন", at: today("10:38") },
        { from: "AI", text: "ধন্যবাদ! আপনার নাম, ফোন নম্বর আর পুরো ঠিকানাটা দিন, প্লিজ।", at: today("10:38"), latency: 900 },
        { from: "CUSTOMER", text: "রফিকুল ইসলাম, 01700-000142, বাসা ১২, রোড ৫, মিরপুর ১০", at: today("10:41") },
        { from: "AI", text: "অর্ডার কনফার্ম হয়েছে। Steadfast কাল দুপুরের মধ্যে প্যাকেট নিয়ে যাবে, ১ থেকে ২ দিনে পৌঁছে যাবে।", at: today("10:42"), latency: 1400 },
      ],
    },
    {
      key: "c2", name: "Nusrat Jahan", channel: "instagram", label: "LEAD", unread: 2, awaiting: false, ai: true,
      contact: { source: "Instagram post, earbuds", first: today("10:20"), address: "Dhanmondi, Dhaka" },
      insight: "Comparing colours before buying. Asked twice about warranty. A short reply with the white stock count may close it.",
      messages: [
        { from: "CUSTOMER", text: "Apu earbuds pro er color ki ki ache?", at: today("10:20") },
        { from: "AI", text: "Earbuds Pro black ar white duita color e ache, dam ৳1,850. White e 12 ta stock ache.", at: today("10:20"), latency: 1100 },
        { from: "CUSTOMER", text: "Warranty koto din?", at: today("10:35") },
        { from: "CUSTOMER", text: "Ar box e charger dibe?", at: today("10:36") },
      ],
    },
    {
      key: "c3", name: "Tanvir Ahmed", channel: "whatsapp", label: "CUSTOMER", unread: 1, awaiting: false, ai: true, window: 23 * 60 + 41,
      contact: { phone: "01700-000377", source: "WhatsApp, returning", first: new Date(now - 26 * 86400_000), address: "Agrabad, Chattogram" },
      insight: "Third order this quarter. Asks for tracking within a day of ordering; sending the link on dispatch would save a message.",
      messages: [
        { from: "HUMAN", text: "Order 1038 is packed and goes to Steadfast in the morning.", at: today("18:02", 1), by: "rahat" },
        { from: "CUSTOMER", text: "Bhai order 1038 kobe pabo?", at: today("10:29") },
      ],
    },
    {
      key: "c4", name: "Sadia Rahman", channel: "telegram", label: "CUSTOMER", unread: 0, awaiting: true, ai: false, handoff: "complaint about a faulty product",
      contact: { phone: "01700-000561", source: "Telegram", first: new Date(now - 8 * 86400_000), address: "Uttara Sector 7, Dhaka" },
      insight: "Reports the 65W charger stopped working after 6 days. Within the 7-day replacement window. Handled by a person, not the AI.",
      messages: [
        { from: "CUSTOMER", text: "চার্জারটা ৬ দিনেই কাজ করছে না। খুবই বাজে অভিজ্ঞতা।", at: today("09:56") },
        { from: "SYSTEM", text: "AI paused and handed this to a person: complaint about a faulty product.", at: today("09:56") },
        { from: "CUSTOMER", text: "কেউ কি উত্তর দিবেন?", at: today("09:58") },
      ],
    },
    {
      key: "c5", name: "Website visitor 4821", channel: "web", label: "LEAD", unread: 0, awaiting: false, ai: true,
      contact: { source: "Website chat, product page", first: today("09:38"), address: "Sylhet" },
      insight: "Outside Dhaka. Interested in the smart watch, which is out of stock; offer to message them when it is back.",
      messages: [
        { from: "CUSTOMER", text: "Do you deliver to Sylhet? And is the S2 watch in stock?", at: today("09:38") },
        { from: "AI", text: "Yes, we deliver across Bangladesh. Outside Dhaka the delivery charge is ৳120 and it takes 2 to 3 days. The Smart watch S2 is out of stock right now. Shall I message you when it is back?", at: today("09:38"), latency: 1300 },
        { from: "CUSTOMER", text: "Yes please", at: today("09:40") },
      ],
    },
    {
      key: "c6", name: "Mahmudul Hasan", channel: "messenger", label: "LEAD", unread: 1, awaiting: true, ai: true, handoff: "bulk discounts are not allowed for the AI",
      contact: { phone: "01700-000815", source: "Facebook page", first: today("20:14", 1), address: "Khulna" },
      insight: "Asking for a bulk price on 50 cables. Bulk pricing is not in the AI's rules, so it waits for a person.",
      messages: [
        { from: "CUSTOMER", text: "50 pcs type-C cable nile wholesale price koto hobe?", at: today("20:14", 1) },
        { from: "SYSTEM", text: "Waiting for a person: bulk discounts are not allowed for the AI.", at: today("20:14", 1) },
      ],
    },
    {
      key: "c7", name: "Farzana Akter", channel: "instagram", label: "CUSTOMER", unread: 0, awaiting: false, ai: true,
      contact: { phone: "01700-000233", source: "Instagram", first: new Date(now - 12 * 86400_000), address: "Bashundhara R/A, Dhaka" },
      insight: "Happy with her last delivery. Good moment to ask for a review.",
      messages: [
        { from: "CUSTOMER", text: "ধন্যবাদ, পেয়ে গেছি। প্যাকেজিং খুব সুন্দর ছিল।", at: today("16:47", 1) },
        { from: "AI", text: "জেনে খুব ভালো লাগলো! কোনো সমস্যা হলে এখানেই জানাবেন।", at: today("16:47", 1), latency: 800 },
      ],
    },
    {
      key: "c8", name: "Arif Chowdhury", channel: "whatsapp", label: "CUSTOMER", unread: 0, awaiting: false, ai: true, window: "closed",
      contact: { phone: "01700-000604", source: "WhatsApp", first: new Date(now - 2 * 86400_000), address: "Rajshahi" },
      insight: "Asked about cash on delivery and went quiet. The 24-hour window has closed; only an approved template can reach him now.",
      messages: [
        { from: "CUSTOMER", text: "COD available?", at: today("15:12", 2) },
        { from: "AI", text: "Ji, shara Bangladesh e cash on delivery ache. Dhakar baire delivery charge ৳120.", at: today("15:12", 2), latency: 1000 },
      ],
    },
  ];

  const contactIds: Record<string, string> = {};
  const convIds: Record<string, string> = {};
  for (const c of convs) {
    const ch = channels[c.channel];
    const externalUserId = `demo_${c.key}`;
    const contact = await prisma.contact.create({
      data: { workspaceId: W, name: c.name, phone: c.contact.phone, address: c.contact.address, source: c.contact.source, firstContactAt: c.contact.first, insight: c.insight, insightAt: new Date(), identities: { create: { channelType: ch.type, externalUserId } } },
    });
    contactIds[c.name] = contact.id;
    const last = c.messages[c.messages.length - 1];
    const windowExpiresAt = c.window === "closed" ? new Date(now - 3600_000) : typeof c.window === "number" ? new Date(now + c.window * 60_000) : null;
    const conv = await prisma.conversation.create({
      data: {
        workspaceId: W, contactId: contact.id, channelId: ch.id, externalThreadId: externalUserId, label: c.label, aiActive: c.ai, awaitingHuman: c.awaiting, handoffReason: c.handoff,
        unreadCount: c.unread, lastMessageAt: last.at, lastMessagePreview: last.text.slice(0, 140), windowExpiresAt,
        assigneeId: c.key === "c4" ? ayesha.id : c.key === "c3" ? rahat.id : null,
      },
    });
    convIds[c.key] = conv.id;
    let i = 0;
    for (const m of c.messages) {
      m.at = new Date(m.at.getTime() + i * 1000); // keep order when two messages share a minute
      await prisma.message.create({
        data: {
          workspaceId: W, conversationId: conv.id, channelId: ch.id, direction: m.from === "CUSTOMER" ? "IN" : "OUT", senderType: m.from, type: m.from === "SYSTEM" ? "SYSTEM" : "TEXT",
          text: m.text, lang: m.from === "SYSTEM" ? null : detectLang(m.text), externalId: `seed_${c.key}_${i++}`, deliveryStatus: m.from === "CUSTOMER" ? "RECEIVED" : "SENT",
          aiLatencyMs: m.latency, authorId: m.by === "rahat" ? rahat.id : null, meta: m.ad ? { referral: { source: "ad", adTitle: m.ad } } : undefined, createdAt: m.at,
        },
      });
    }
  }

  // ---- orders 1037 to 1042 ----
  const orders: { n: number; who: string; ch: ChannelType; items: [string, number][]; delivery: number; pay: "COD" | "BKASH"; status: OrderStatus; tracking?: string; at: Date; by: "AI" | "HUMAN"; address: string; phone?: string; conv?: string }[] = [
    { n: 1037, who: "Nadia Islam", ch: "WEB", items: [["Smart watch S2", 1]], delivery: 60, pay: "BKASH", status: "RETURNED", tracking: "SF-0000-1037", at: new Date(now - 4 * 86400_000), by: "AI", address: "Banani, Dhaka" },
    { n: 1038, who: "Tanvir Ahmed", ch: "WHATSAPP", items: [["Type-C cable, 1 m braided", 4]], delivery: 120, pay: "COD", status: "IN_TRANSIT", tracking: "SF-0000-1038", at: new Date(now - 2 * 86400_000), by: "HUMAN", address: "Agrabad, Chattogram", phone: "01700-000377", conv: "c3" },
    { n: 1039, who: "Shirin Sultana", ch: "MESSENGER", items: [["Power bank 20000mAh, 22.5W", 2]], delivery: 120, pay: "COD", status: "IN_TRANSIT", tracking: "SF-0000-1039", at: new Date(now - 86400_000), by: "AI", address: "Cumilla Sadar" },
    { n: 1040, who: "Farzana Akter", ch: "INSTAGRAM", items: [["Wireless earbuds Pro", 1]], delivery: 60, pay: "COD", status: "DELIVERED", tracking: "SF-0000-1040", at: new Date(now - 86400_000), by: "AI", address: "Bashundhara R/A, Dhaka", phone: "01700-000233", conv: "c7" },
    { n: 1041, who: "Kamrul Hasan", ch: "WHATSAPP", items: [["GaN charger 65W, 3 ports", 1], ["Type-C cable, 1 m braided", 2]], delivery: 60, pay: "BKASH", status: "CONFIRMED", at: today("09:15"), by: "HUMAN", address: "Mohammadpur, Dhaka" },
    { n: 1042, who: "Rafiqul Islam", ch: "MESSENGER", items: [["Power bank 20000mAh, 22.5W", 1]], delivery: 60, pay: "COD", status: "PICKUP_BOOKED", tracking: "SF-0000-1042", at: today("10:42"), by: "AI", address: "House 12, Road 5, Mirpur 10, Dhaka", phone: "01700-000142", conv: "c1" },
  ];
  const prices: Record<string, number> = { "Power bank 20000mAh, 22.5W": 2450, "Wireless earbuds Pro": 1850, "GaN charger 65W, 3 ports": 1650, "Type-C cable, 1 m braided": 350, "Smart watch S2": 3200 };
  const flow: OrderStatus[] = ["CONFIRMED", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED"];
  for (const o of orders) {
    let contactId = contactIds[o.who];
    if (!contactId) {
      const c = await prisma.contact.create({ data: { workspaceId: W, name: o.who, address: o.address, source: o.ch === "WEB" ? "Website chat" : o.ch === "WHATSAPP" ? "WhatsApp" : "Facebook page", firstContactAt: o.at } });
      contactId = contactIds[o.who] = c.id;
    }
    const subtotal = o.items.reduce((n, [name, q]) => n + prices[name] * q, 0) * 100;
    const steps = o.status === "RETURNED" ? [...flow.slice(0, 3), "RETURNED" as OrderStatus] : flow.slice(0, flow.indexOf(o.status) + 1);
    const created = await prisma.order.create({
      data: {
        workspaceId: W, number: o.n, contactId, conversationId: o.conv ? convIds[o.conv] : null, channelType: o.ch, status: o.status, paymentMode: o.pay, customerName: o.who, phone: o.phone, address: o.address,
        subtotalPaisa: subtotal, deliveryChargePaisa: o.delivery * 100, totalPaisa: subtotal + o.delivery * 100, courierProvider: o.tracking ? "steadfast" : null,
        consignmentId: o.tracking ? `DEMO-${o.n}` : null, trackingCode: o.tracking ?? null, createdByType: o.by, createdById: o.by === "HUMAN" ? rahat.id : null, createdAt: o.at,
        items: { create: o.items.map(([name, q]) => ({ name, quantity: q, unitPricePaisa: prices[name] * 100, productId: products[name] })) },
        events: { create: steps.map((s, i) => ({ status: s, actorType: i === 0 ? o.by : "SYSTEM", note: s === "RETURNED" ? "Returned: customer refused the parcel" : null, createdAt: new Date(o.at.getTime() + i * 3600_000) })) },
      },
    });
    if (o.status !== "RETURNED") await prisma.contact.update({ where: { id: contactId }, data: { lifetimePaisa: { increment: created.totalPaisa } } });
    if (o.conv) {
      await prisma.message.create({
        data: { workspaceId: W, conversationId: convIds[o.conv], direction: "OUT", senderType: "SYSTEM", type: "ORDER_CARD", text: `Order #${o.n} placed`, orderId: created.id, deliveryStatus: "SENT", createdAt: new Date(o.at.getTime() + 10_000) },
      });
    }
  }

  // ---- posts and comments ----
  const posts = [
    {
      ch: "messenger", title: "Power bank 20000mAh, back in stock", at: today("08:00"),
      comments: [
        ["Jahid Hasan", "দাম কত ভাই?", "Price question", "ইনবক্স চেক করুন, দাম আর ডেলিভারি চার্জ পাঠিয়েছি।", "REPLIED", today("10:12")],
        ["Rumana Akter", "Chattogram e delivery hobe?", "Delivery", "Ji, Chattogram e 2 theke 3 dine pouche jabe. Details inbox e dilam.", "REPLIED", today("10:05")],
        ["Promo Deals BD", "Earn ৳50,000 per month from home, click the link in our bio!!", "Spam", null, "HIDDEN", today("09:58")],
        ["Sabbir Rahman", "2 ta nile discount ache?", "Order intent", null, "REVIEW", today("09:44")],
      ],
    },
    {
      ch: "instagram", title: "Earbuds Pro in white", at: today("19:30", 1),
      comments: [
        ["Tasnim Ferdous", "Is the white one still available?", "Stock question", "Yes, 12 left in white. Sent you the details in DM.", "REPLIED", today("20:10", 1)],
        ["Anonymous 8812", "Fake product, keu kinben na", "Troll", null, "REVIEW", today("21:02", 1)],
      ],
    },
  ] as const;
  let k = 0;
  for (const p of posts) {
    const post = await prisma.post.create({ data: { workspaceId: W, channelId: channels[p.ch].id, externalId: `demo_post_${k}`, title: p.title, postedAt: p.at } });
    for (const [name, text, category, reply, state, at] of p.comments) {
      await prisma.comment.create({
        data: { workspaceId: W, postId: post.id, externalId: `demo_comment_${k++}`, authorName: name, text, lang: detectLang(text), category, reply, state, repliedBy: reply ? "AI" : null, repliedAt: reply ? at : null, confidence: 0.9, createdAt: at },
      });
    }
  }

  // ---- leads ----
  const leads: [string, ChannelType, string, "NEW" | "CONTACTED" | "QUALIFIED" | "WON" | "LOST", string | null, string][] = [
    ["Nusrat Jahan", "INSTAGRAM", "Earbuds post", "NEW", null, "Asked about colours and warranty"],
    ["Website visitor 4821", "WEB", "Product page", "NEW", null, "Wants the S2 watch when back in stock"],
    ["Mahmudul Hasan", "MESSENGER", "Facebook page", "CONTACTED", ayesha.id, "50 cables, needs a bulk price"],
    ["Sabbir Rahman", "MESSENGER", "Power bank post", "CONTACTED", null, "Two power banks, asked for a discount"],
    ["Lamia Haque", "WHATSAPP", "WhatsApp", "QUALIFIED", rahat.id, "Office order, 10 chargers"],
    ["Kamrul Hasan", "WHATSAPP", "WhatsApp", "WON", rahat.id, "Order 1041"],
    ["Imran Kabir", "INSTAGRAM", "Instagram post", "LOST", null, "Bought elsewhere, cheaper"],
  ];
  for (const [name, ch, source, stage, ownerId, note] of leads) {
    let contactId = contactIds[name];
    if (!contactId) contactId = contactIds[name] = (await prisma.contact.create({ data: { workspaceId: W, name, source } })).id;
    const conv = convs.find((c) => c.name === name);
    await prisma.lead.create({ data: { workspaceId: W, contactId, conversationId: conv ? convIds[conv.key] : null, channelType: ch, source, stage, ownerId, note } });
  }

  // ---- knowledge ----
  const policy = `Delivery and returns policy.
Inside Dhaka delivery charge is 60 taka and takes 1 to 2 days. Outside Dhaka delivery charge is 120 taka and takes 2 to 3 days. Cash on delivery is available across Bangladesh. bKash payment is also accepted.

Replacement: a faulty product can be replaced within 7 days of delivery. Keep the box and the invoice. Change of mind returns are not accepted after the parcel is opened.`;
  const warranty = `Warranty card.
Wireless earbuds Pro: 6-month replacement warranty. The box does not include a charger; it comes with a Type-C cable.
Power bank 20000mAh: 1-year warranty. GaN charger 65W: 1-year warranty. Smart watch S2: 6-month warranty. Cables: 3-month warranty.`;
  const { chunkText } = await import("../src/ai/knowledge.ts");
  for (const [title, type, content, at] of [
    ["Delivery and returns policy", "TEXT", policy, new Date(now - 8 * 86400_000)],
    ["Warranty card (PDF)", "FILE", warranty, new Date(now - 12 * 86400_000)],
  ] as const) {
    const src = await prisma.knowledgeSource.create({ data: { workspaceId: W, type, title, content, status: "INDEXED", createdAt: at } });
    await prisma.knowledgeChunk.createMany({ data: chunkText(content).map((text, i) => ({ workspaceId: W, sourceId: src.id, position: i, text })) });
  }
  await prisma.knowledgeSource.create({ data: { workspaceId: W, type: "WEBSITE", title: "examplegadget.com.bd", url: "https://examplegadget.com.bd", status: "PENDING" } });

  // ---- one week of past message volume for the dashboard: [weekday, AI, person] ----
  const week = [[6, 142, 38], [5, 168, 41], [4, 121, 29], [3, 155, 44], [2, 176, 39], [1, 189, 47], [0, 164, 36]];
  const archiveContact = await prisma.contact.create({ data: { workspaceId: W, name: "Past customers (sample volume)", source: "Seed", deletedAt: new Date() } });
  const archive = await prisma.conversation.create({ data: { workspaceId: W, contactId: archiveContact.id, channelId: channels.messenger.id, status: "CLOSED", aiActive: false, lastMessageAt: new Date(now - 8 * 86400_000) } });
  const rows: any[] = [];
  for (const [daysAgo, ai, human] of week) {
    // Spread each day's messages from 00:05 Dhaka time, 15 seconds apart, never in the future.
    const dhakaMidnight = Math.floor((now + 6 * 3600_000) / 86400_000) * 86400_000 - 6 * 3600_000;
    const base = dhakaMidnight - daysAgo * 86400_000 + 5 * 60_000;
    const at = (i: number) => new Date(Math.min(base + i * 15_000, now - 60_000 - i));
    for (let i = 0; i < ai; i++) rows.push({ workspaceId: W, conversationId: archive.id, direction: "OUT", senderType: "AI", text: "(sample)", deliveryStatus: "SENT", aiLatencyMs: 800 + ((i * 37) % 900), createdAt: at(i) });
    for (let i = 0; i < human; i++) rows.push({ workspaceId: W, conversationId: archive.id, direction: "OUT", senderType: "HUMAN", text: "(sample)", deliveryStatus: "SENT", createdAt: at(ai + i) });
  }
  await prisma.message.createMany({ data: rows });

  await prisma.automationRule.create({ data: { workspaceId: W, name: "Shop address", keywords: ["dokan kothay", "দোকান কোথায়", "shop address"], replyText: "আমাদের দোকান মোতালেব প্লাজা, ঢাকা। সকাল ১০টা থেকে রাত ৯টা খোলা।" } });

  await prisma.notification.createMany({
    data: [
      { workspaceId: W, type: "handoff", title: "Sadia Rahman needs a person", body: "complaint about a faulty product", link: `/messages/${convIds.c4}` },
      { workspaceId: W, type: "handoff", title: "Mahmudul Hasan needs a person", body: "bulk price for 50 cables", link: `/messages/${convIds.c6}` },
      { workspaceId: W, type: "order", title: "AI placed order #1042", body: "Rafiqul Islam, ৳2,510", link: "/orders/1042" },
    ],
  });

  console.log(`Seeded "${ws.name}" (workspace id ${W}). Sign in as ayesha@example.com / password123`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
