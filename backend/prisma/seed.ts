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
import { RULE_TEMPLATES } from "../src/services/automation.ts";
import { LANDING } from "../src/sites/templates.ts";
import { createPayroll, payPayslip, postRecurringCosts, prevMonth, thisMonth } from "../src/services/payroll.ts";
import { ensureDefaultTags } from "../src/services/tags.ts";

/** Free stock photos (Unsplash) so the demo website and POS have pictures. */
const PRODUCT_IMAGES: Record<string, string[]> = {
  "PB-20K": ["https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?w=900", "https://images.unsplash.com/photo-1585995603413-eb35b5f4a50b?w=900"],
  "TWS-PRO": ["https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=900", "https://images.unsplash.com/photo-1606220588913-b3aacb4d2f46?w=900"],
  "GAN-65": ["https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=900"],
  "CBL-C1": ["https://images.unsplash.com/photo-1601524909162-ae8725290836?w=900"],
  "WCH-S2": ["https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=900", "https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?w=900"],
};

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
    // A shop often runs more than one page and number: a second Facebook page, a wholesale WhatsApp, TikTok and YouTube.
    ["messenger2", "MESSENGER", "Example Gadget Outlet", "demo_page_1002"],
    ["whatsapp2", "WHATSAPP", "+880 1700-000901 (Wholesale)", "demo_wa_1002"],
    ["tiktok", "TIKTOK", "@examplegadget.bd", "demo_tt_1001"],
    ["youtube", "YOUTUBE", "Example Gadget House", "demo_yt_1001"],
    // Posting-only platforms, as demos: X, LinkedIn page and a Pinterest account with its boards.
    ["x", "X", "@examplegadgetbd", "demo_x_1001"],
    ["linkedin", "LINKEDIN", "Example Gadget Ltd", "urn:li:organization:1001"],
    ["pinterest", "PINTEREST", "examplegadget", "demo_pin_1001"],
  ] as const) {
    const posting = ["TIKTOK", "YOUTUBE", "X", "LINKEDIN", "PINTEREST"].includes(type);
    const settings =
      type === "TELEGRAM" ? { postChatId: "@examplegadgetbd" }
      : type === "PINTEREST" ? { demo: true, boardId: "demo_board_1", boards: [{ value: "demo_board_1", label: "Shop products" }, { value: "demo_board_2", label: "Offers" }] }
      : posting || key.endsWith("2") ? { demo: true } : undefined;
    const c = await prisma.channel.create({
      data: { workspaceId: W, type, name, externalId, accessTokenEnc: type === "WEB" ? null : encrypt("demo-token"), secretEnc: type === "TELEGRAM" ? encrypt("demo-secret") : null, publicKey: type === "WEB" ? "wk_demo_example_gadget" : null, settings },
    });
    channels[key] = { id: c.id, type };
  }

  const products: Record<string, string> = {};
  const costs: Record<string, number> = {};
  const skuIds: Record<string, string> = {};
  const skuInfo: Record<string, { name: string; pricePaisa: number }> = {};
  // What making or buying one unit really costs, line by line (the product's cost is their sum).
  const BREAKDOWN: Record<string, [string, number][]> = {
    "PB-20K": [["Bought from supplier", 1600], ["Import duty and shipping", 120], ["Box and bubble wrap", 40], ["Warranty reserve", 20]],
    "TWS-PRO": [["Bought from supplier", 1020], ["Import duty and shipping", 80], ["Box", 30], ["Warranty reserve", 20]],
    "GAN-65": [["Bought from supplier", 930], ["Import duty and shipping", 70], ["Box", 30], ["Warranty reserve", 20]],
    "CBL-C1": [["Bought from supplier", 135], ["Shipping", 15], ["Pouch", 10]],
    "WCH-S2": [["Bought from supplier", 2100], ["Import duty and shipping", 180], ["Box", 40], ["Warranty reserve", 30]],
  };
  for (const [sku, name, price, stock, cost, barcode, description] of [
    ["PB-20K", "Power bank 20000mAh, 22.5W", 2450, 38, 1780, "8941100000011", "20000mAh with 22.5W fast charging. Charges a phone about four times. 1-year warranty."],
    ["TWS-PRO", "Wireless earbuds Pro", 1850, 12, 1150, "8941100000028", "Noise cancelling earbuds with 30 hours of battery including the case. 6-month replacement warranty."],
    ["GAN-65", "GaN charger 65W, 3 ports", 1650, 12, 1050, "8941100000035", "Charges a laptop, phone and earbuds at once. Small enough for a pocket."],
    ["CBL-C1", "Type-C cable, 1 m braided", 350, 140, 160, "8941100000042", "Braided Type-C to Type-C, 60W."],
    ["WCH-S2", "Smart watch S2", 3200, 0, 2350, "8941100000059", "Heart rate, sleep and 14-day battery."],
  ] as const) {
    const images = PRODUCT_IMAGES[sku] ?? [];
    const costBreakdown = BREAKDOWN[sku].map(([label, taka]) => ({ label, amountPaisa: taka * 100 }));
    const p = await prisma.product.create({ data: { workspaceId: W, sku, name, pricePaisa: price * 100, stock, costPaisa: cost * 100, costBreakdown, barcode, description, images } });
    costs[name] = cost;
    products[name] = p.id;
    skuIds[sku] = p.id;
    skuInfo[sku] = { name, pricePaisa: price * 100 };
  }
  const earbuds = products["Wireless earbuds Pro"];
  await prisma.productVariant.createMany({ data: [{ productId: earbuds, name: "Black", stock: 0 }, { productId: earbuds, name: "White", stock: 12 }] });

  // ---- outlets: the shop, a mall outlet and a warehouse, each product's stock split between them ----
  // The levels add up to each product's total stock. Cables came in at the warehouse and ten went to the mall.
  const locs = {
    shop: await prisma.location.create({ data: { workspaceId: W, name: "Motalib Plaza shop", type: "outlet", address: "Motalib Plaza, Hatirpool, Dhaka", phone: "01700-000900", isDefault: true, sort: 0 } }),
    mall: await prisma.location.create({ data: { workspaceId: W, name: "Bashundhara City outlet", type: "outlet", address: "Level 5, Bashundhara City, Dhaka", phone: "01700-000910", sort: 1 } }),
    store: await prisma.location.create({ data: { workspaceId: W, name: "Tejgaon warehouse", type: "warehouse", address: "Tejgaon I/A, Dhaka", sort: 2 } }),
  };
  {
    const split: Record<string, [number, number, number]> = { "PB-20K": [14, 8, 16], "TWS-PRO": [5, 3, 4], "GAN-65": [6, 3, 3], "CBL-C1": [40, 30, 70], "WCH-S2": [0, 0, 0] };
    const opening: Record<string, [number, number, number]> = { "CBL-C1": [40, 20, 80] };
    const where = [locs.shop, locs.mall, locs.store];
    const opened = new Date(now - 30 * 86400_000);
    const levelRows: { workspaceId: string; locationId: string; productId: string; variantKey: string; quantity: number }[] = [];
    const moveRows: { workspaceId: string; productId: string; variantId?: string; locationId: string; kind: string; change: number; reason: string; actorId: string; createdAt: Date }[] = [];
    for (const [sku, qty] of Object.entries(split)) {
      const productId = skuIds[sku];
      qty.forEach((q, i) => levelRows.push({ workspaceId: W, locationId: where[i].id, productId, variantKey: "", quantity: q }));
      (opening[sku] ?? qty).forEach((q, i) => q && moveRows.push({ workspaceId: W, productId, locationId: where[i].id, kind: "in", change: q, reason: "Opening stock", actorId: ayesha.id, createdAt: opened }));
    }
    const sent = new Date(now - 7 * 86400_000);
    moveRows.push(
      { workspaceId: W, productId: skuIds["CBL-C1"], locationId: locs.store.id, kind: "transfer_out", change: -10, reason: "To Bashundhara City outlet", actorId: ayesha.id, createdAt: sent },
      { workspaceId: W, productId: skuIds["CBL-C1"], locationId: locs.mall.id, kind: "transfer_in", change: 10, reason: "From Tejgaon warehouse", actorId: ayesha.id, createdAt: sent },
    );
    // Earbuds come in two colours: Black is sold out, White is split like the product.
    for (const v of await prisma.productVariant.findMany({ where: { productId: earbuds } })) {
      const qty = v.stock ? split["TWS-PRO"] : [0, 0, 0];
      qty.forEach((q, i) => levelRows.push({ workspaceId: W, locationId: where[i].id, productId: earbuds, variantKey: v.id, quantity: q }));
    }
    await prisma.stockLevel.createMany({ data: levelRows });
    await prisma.stockMove.createMany({ data: moveRows });
  }

  // ---- conversations ----
  type M = { from: SenderType; text: string; at: Date; latency?: number; by?: string; ad?: string };
  const convs: {
    key: string; name: string; channel: string; label: "CUSTOMER" | "LEAD" | "ORDER"; tags?: string[]; unread: number; awaiting: boolean; ai: boolean; window?: number | "closed";
    contact: { phone?: string; source: string; first: Date; address: string }; insight: string; handoff?: string; messages: M[];
  }[] = [
    {
      key: "c1", tags: ["Order placed"], name: "Rafiqul Islam", channel: "messenger", label: "ORDER", unread: 0, awaiting: false, ai: true,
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
      key: "c2", tags: ["Price asked", "Follow up"], name: "Nusrat Jahan", channel: "instagram", label: "LEAD", unread: 2, awaiting: false, ai: true,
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
      key: "c4", tags: ["Complaint"], name: "Sadia Rahman", channel: "telegram", label: "CUSTOMER", unread: 0, awaiting: true, ai: false, handoff: "complaint about a faulty product",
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
      key: "c6", tags: ["Wholesale", "Follow up"], name: "Mahmudul Hasan", channel: "messenger", label: "LEAD", unread: 1, awaiting: true, ai: true, handoff: "bulk discounts are not allowed for the AI",
      contact: { phone: "01700-000815", source: "Facebook page", first: today("20:14", 1), address: "Khulna" },
      insight: "Asking for a bulk price on 50 cables. Bulk pricing is not in the AI's rules, so it waits for a person.",
      messages: [
        { from: "CUSTOMER", text: "50 pcs type-C cable nile wholesale price koto hobe?", at: today("20:14", 1) },
        { from: "SYSTEM", text: "Waiting for a person: bulk discounts are not allowed for the AI.", at: today("20:14", 1) },
      ],
    },
    {
      key: "c7", tags: ["VIP"], name: "Farzana Akter", channel: "instagram", label: "CUSTOMER", unread: 0, awaiting: false, ai: true,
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
        workspaceId: W, contactId: contact.id, channelId: ch.id, externalThreadId: externalUserId, label: c.label, tags: c.tags ?? [], aiActive: c.ai, awaitingHuman: c.awaiting, handoffReason: c.handoff,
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
        workspaceId: W, number: o.n, contactId, conversationId: o.conv ? convIds[o.conv] : null, channelType: o.ch,
        origin: o.conv ? "chat" : o.ch === "WEB" ? "website" : o.n === 1041 ? "phone" : "comment",
        links: o.conv ? { create: { workspaceId: W, conversationId: convIds[o.conv], reason: "placed", linkedById: o.by === "HUMAN" ? rahat.id : null, linkedByType: o.by } } : undefined, status: o.status, paymentMode: o.pay, customerName: o.who, phone: o.phone, address: o.address,
        subtotalPaisa: subtotal, deliveryChargePaisa: o.delivery * 100, totalPaisa: subtotal + o.delivery * 100, courierProvider: o.tracking ? "steadfast" : null,
        consignmentId: o.tracking ? `DEMO-${o.n}` : null, trackingCode: o.tracking ?? null, createdByType: o.by, createdById: o.by === "HUMAN" ? rahat.id : null, createdAt: o.at,
        courierFeePaisa: o.tracking ? (o.delivery === 60 ? 6000 : 11000) : 0,
        items: { create: o.items.map(([name, q]) => ({ name, quantity: q, unitPricePaisa: prices[name] * 100, unitCostPaisa: (costs[name] ?? 0) * 100, productId: products[name] })) },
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

  // ---- a website order, and the customer later asks in WhatsApp to cancel it: the chat is attached to the order ----
  {
    const placed = new Date(now - 20 * 3600_000), asked = today("11:05");
    const conv = convIds.c8, contactId = contactIds["Arif Chowdhury"];
    const o = await prisma.order.create({
      data: {
        workspaceId: W, number: 1043, contactId, conversationId: conv, channelType: "WEB", source: "STOREFRONT", origin: "website", status: "CONFIRMED", paymentMode: "COD", customerName: "Arif Chowdhury", phone: "01700-000604", address: "Rajshahi",
        subtotalPaisa: 2 * 245000, deliveryChargePaisa: 12000, totalPaisa: 2 * 245000 + 12000, createdByType: "SYSTEM", createdAt: placed,
        items: { create: [{ name: "Power bank 20000mAh, 22.5W", quantity: 2, unitPricePaisa: 245000, unitCostPaisa: 178000, productId: products["Power bank 20000mAh, 22.5W"] }] },
        events: { create: [{ status: "CONFIRMED", actorType: "SYSTEM", note: "Placed on the website", createdAt: placed }, { status: "CONFIRMED", actorType: "HUMAN", actorId: rahat.id, note: "Chat attached: Wants to cancel. Ordered two by mistake, wants one", createdAt: asked }] },
        links: { create: { workspaceId: W, conversationId: conv, reason: "cancel", note: "Ordered two by mistake, wants one", linkedById: rahat.id, linkedByType: "HUMAN", createdAt: asked } },
      },
    });
    const ch = channels.whatsapp.id;
    const text = "Bhai ami kal website e order korechilam #1043, bhul kore 2 ta power bank diye felechi. 1 ta cancel kora jabe?";
    await prisma.message.create({ data: { workspaceId: W, conversationId: conv, channelId: ch, direction: "IN", senderType: "CUSTOMER", type: "TEXT", text, lang: detectLang(text), externalId: "seed_c8_cancel", deliveryStatus: "RECEIVED", createdAt: asked } });
    await prisma.message.create({ data: { workspaceId: W, conversationId: conv, direction: "OUT", senderType: "SYSTEM", type: "ORDER_CARD", text: "Order #1043 attached", orderId: o.id, deliveryStatus: "SENT", meta: { linkReason: "cancel" }, createdAt: new Date(asked.getTime() + 60_000) } });
    await prisma.conversation.update({ where: { id: conv }, data: { lastMessageAt: asked, lastMessagePreview: text.slice(0, 140), unreadCount: 1, tags: ["Cancel request"], label: "ORDER" } });
  }

  // ---- three months of past online orders, so reports and profit and loss have something to show ----
  {
    const first = ["Rahim", "Karim", "Sumaiya", "Tania", "Arif", "Nabila", "Fahim", "Rupa", "Sakib", "Mim", "Jamal", "Lima", "Hasan", "Priya", "Rony", "Sadia"];
    const last = ["Ahmed", "Hossain", "Akter", "Islam", "Chowdhury", "Khan", "Sarkar", "Begum", "Uddin", "Das"];
    const places = ["Mirpur, Dhaka", "Uttara, Dhaka", "Dhanmondi, Dhaka", "Agrabad, Chattogram", "Zindabazar, Sylhet", "Shaheb Bazar, Rajshahi", "Sonadanga, Khulna", "Cumilla Sadar", "Gazipur", "Narayanganj"];
    const catalog = Object.entries(prices);
    const past: { id: string; name: string; phone: string; address: string }[] = [];
    for (let i = 0; i < 80; i++) past.push({ id: crypto.randomUUID(), name: `${first[i % first.length]} ${last[(i * 7) % last.length]}`, phone: `0171${String(1000000 + i * 7919).slice(-7)}`, address: places[i % places.length] });
    await prisma.contact.createMany({ data: past.map((c, i) => ({ id: c.id, workspaceId: W, name: c.name, phone: c.phone, address: c.address, source: ["Facebook page", "Instagram", "WhatsApp", "Website"][i % 4], firstContactAt: new Date(now - 100 * 86400_000) })) });
    const chs: ChannelType[] = ["MESSENGER", "MESSENGER", "INSTAGRAM", "WHATSAPP", "WEB"];
    const orderRows: any[] = [], itemRows: any[] = [], eventRows: any[] = [];
    let num = 100, seedN = 17;
    const rnd = () => ((seedN = (seedN * 16807) % 2147483647) / 2147483647);
    for (let d = 95; d >= 5; d--) {
      const count = 4 + Math.floor(rnd() * 5);
      for (let k = 0; k < count; k++) {
        const c = past[Math.floor(rnd() * past.length)];
        const lines = Array.from({ length: 1 + (rnd() < 0.3 ? 1 : 0) }, () => catalog[Math.floor(rnd() * 4)]);
        const id = crypto.randomUUID();
        const at = new Date(now - d * 86400_000 + Math.floor(rnd() * 12 * 3600_000));
        const inside = c.address.includes("Dhaka");
        const items = lines.map(([name, price]) => ({ id: crypto.randomUUID(), orderId: id, productId: products[name], name, quantity: name.startsWith("Type-C") ? 1 + Math.floor(rnd() * 3) : 1, unitPricePaisa: price * 100, unitCostPaisa: (costs[name] ?? 0) * 100 }));
        const subtotal = items.reduce((n, i) => n + i.quantity * i.unitPricePaisa, 0);
        const delivery = inside ? 6000 : 12000;
        const status: OrderStatus = rnd() < 0.08 ? "RETURNED" : "DELIVERED";
        const chType = chs[Math.floor(rnd() * chs.length)];
        const r2 = rnd();
        orderRows.push({ id, workspaceId: W, number: num++, contactId: c.id, channelType: chType, origin: chType === "WEB" ? "website" : r2 < 0.12 ? "phone" : r2 < 0.22 ? "comment" : "chat", status, paymentMode: "COD", paymentStatus: status === "DELIVERED" ? "PAID" : "UNPAID", paidPaisa: status === "DELIVERED" ? subtotal + delivery : 0, customerName: c.name, phone: c.phone, address: c.address, subtotalPaisa: subtotal, deliveryChargePaisa: delivery, totalPaisa: subtotal + delivery, courierProvider: "steadfast", consignmentId: `HIST-${id.slice(0, 8)}`, trackingCode: `SF-H-${num}`, courierFeePaisa: inside ? 6000 : 11000, createdByType: rnd() < 0.7 ? "AI" : "HUMAN", createdAt: at });
        itemRows.push(...items);
        eventRows.push({ orderId: id, status: "CONFIRMED", actorType: "AI", note: "Order placed", createdAt: at }, { orderId: id, status, actorType: "SYSTEM", note: status === "RETURNED" ? "Steadfast: returned" : "Steadfast: delivered", createdAt: new Date(at.getTime() + 2 * 86400_000) });
      }
    }
    await prisma.order.createMany({ data: orderRows });
    await prisma.orderItem.createMany({ data: itemRows });
    await prisma.orderEvent.createMany({ data: eventRows });
    // createMany skips the per-order bookkeeping: give these customers their lifetime spend.
    await prisma.$executeRaw`UPDATE "Contact" c SET "lifetimePaisa" = t.total FROM (SELECT "contactId", SUM("totalPaisa")::int AS total FROM "Order" WHERE "workspaceId" = ${W} AND status <> 'RETURNED' AND "deletedAt" IS NULL GROUP BY "contactId") t WHERE c.id = t."contactId"`;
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
        ["Monir Hossain", "আমার নাম্বার ০১৭১১২২৩৩৪৪ কল দেন, ২টা লাগবে", "Phone number", null, "HIDDEN", today("09:31")],
        ["Gadget Point BD", "আরো কম দামে পেতে আমাদের পেজে আসুন www.example-shop.com", "Link", null, "HIDDEN", today("09:20")],
        ["Shakil Ahmed", "@Rahim @Karim", "Tag only", null, "REPLIED", today("09:12")],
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
    const media = p.ch === "messenger" ? PRODUCT_IMAGES["PB-20K"][0] : PRODUCT_IMAGES["TWS-PRO"][1];
    const post = await prisma.post.create({ data: { workspaceId: W, channelId: channels[p.ch].id, externalId: `demo_post_${k}`, title: p.title, caption: p.title, mediaUrl: media, postedAt: p.at, reach: 3200 + k * 410, likes: 180 + k * 23, shares: 14 + k } });
    const why: Record<string, string> = { Spam: "Spam: promotes another page or offer", "Phone number": "Phone number 01711223344 hidden, saved as a lead", Link: "Link to another site", "Tag only": "Only tags friends: no reply needed", Troll: "Complaint or accusation: a person should answer" };
    for (const [name, text, category, reply, state, at] of p.comments) {
      await prisma.comment.create({
        data: { workspaceId: W, postId: post.id, externalId: `demo_comment_${k++}`, authorName: name, text, lang: detectLang(text), category, reply, state, filterReason: why[category] ?? null, repliedBy: reply ? "AI" : category === "Tag only" ? "SYSTEM" : null, repliedAt: reply ? at : null, confidence: 0.9, createdAt: at },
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

  // ---- POS, payments, ads, calls, website: demo data for the newer modules ----
  const { upsertIntegration } = await import("../src/services/integrations.ts");
  const { syncAds } = await import("../src/routes/ads.ts");
  const { ringUp, openShift } = await import("../src/services/pos.ts");
  const { templateOf } = await import("../src/sites/templates.ts");

  // Payment gateways: local ones for Bangladeshi customers, PayPal (charged in USD) for everyone else.
  await upsertIntegration(W, "PAYMENT", "sslcommerz", { credentials: { storeId: "demo-store", storePassword: "demo-pass", mode: "sandbox" }, config: { countries: ["BD"] }, isDefault: true });
  await upsertIntegration(W, "PAYMENT", "bkash", { credentials: { appKey: "demo", appSecret: "demo", username: "demo", password: "demo", mode: "sandbox" }, config: { countries: ["BD"] }, priority: 1 });
  await upsertIntegration(W, "PAYMENT", "paypal", { credentials: { clientId: "demo", clientSecret: "demo", mode: "sandbox" }, config: { countries: ["*"], chargeCurrency: "USD", rate: 0.0082 }, priority: 2 });

  // Ad accounts (sample numbers while ADS_MODE=mock) and five months of history.
  await upsertIntegration(W, "ADS", "meta", { credentials: { adAccountId: "1234567890", accessToken: "demo" } });
  await upsertIntegration(W, "ADS", "tiktok", { credentials: { advertiserId: "7000000000", accessToken: "demo" } });
  await upsertIntegration(W, "ADS", "google", { credentials: { customerId: "1234567890", developerToken: "demo", clientId: "demo", clientSecret: "demo", refreshToken: "demo" } });
  const day = (k: number) => new Date(now - k * 86400_000).toISOString().slice(0, 10);
  await syncAds(W, day(150), day(0));

  // A demo phone line and a few past calls.
  await upsertIntegration(W, "TELEPHONY", "demo", { credentials: { number: "09610-000900" } });
  const line = await prisma.integration.findFirstOrThrow({ where: { workspaceId: W, kind: "TELEPHONY" } });
  const callers = await prisma.contact.findMany({ where: { workspaceId: W, phone: { not: null } }, take: 4 });
  const callRows: [number, "IN" | "OUT", "COMPLETED" | "MISSED", number, string | null, string | null][] = [
    [0.1, "IN", "COMPLETED", 184, "Asked if the GaN charger works with a MacBook. Yes; sent the link on WhatsApp.", "Order placed"],
    [0.3, "IN", "MISSED", 0, null, null],
    [1.2, "OUT", "COMPLETED", 96, "Confirmed address before booking the courier.", "Confirmed"],
    [2.5, "IN", "COMPLETED", 241, "Earbuds not pairing; walked through a reset, fixed.", "Support"],
    [3.1, "OUT", "MISSED", 0, null, "Call back"],
  ];
  for (const [i, [daysAgo, dir, status, dur, note, outcome]] of callRows.entries()) {
    const c = callers[i % Math.max(1, callers.length)];
    const at = new Date(now - daysAgo * 86400_000);
    await prisma.call.create({
      data: { workspaceId: W, integrationId: line.id, provider: "demo", direction: dir, status, fromNumber: dir === "IN" ? (c?.phone ?? "01712-000000") : "09610-000900", toNumber: dir === "IN" ? "09610-000900" : (c?.phone ?? "01712-000000"), contactId: c?.id, agentId: status === "COMPLETED" || dir === "OUT" ? (i % 2 ? rahat.id : ayesha.id) : null, startedAt: at, answeredAt: status === "COMPLETED" ? new Date(at.getTime() + 8000) : null, endedAt: new Date(at.getTime() + 8000 + dur * 1000), durationSec: dur, note, outcome },
    });
  }

  // ---- ads against sales: about two in five past orders came from a synced campaign ----
  const campaigns = await prisma.adInsight.findMany({ where: { workspaceId: W }, distinct: ["provider", "campaignId"], select: { provider: true, campaignId: true, campaignName: true }, orderBy: { date: "desc" } });
  {
    const pool = (p: string) => campaigns.filter((c) => c.provider === p);
    const [meta, tiktok, google] = [pool("meta"), pool("tiktok"), pool("google")];
    const hist = await prisma.order.findMany({ where: { workspaceId: W, number: { lt: 1000 } }, select: { id: true, channelType: true }, orderBy: { createdAt: "asc" } });
    const groups = new Map<string, { c: (typeof campaigns)[number]; ids: string[] }>();
    hist.forEach((o, i) => {
      if (i % 5 > 1) return;
      const from = o.channelType === "WEB" ? (i % 2 ? google : meta) : o.channelType === "INSTAGRAM" && i % 3 === 0 ? tiktok : meta;
      if (!from.length) return;
      const c = from[i % from.length];
      const key = `${c.provider}|${c.campaignId}`;
      if (!groups.has(key)) groups.set(key, { c, ids: [] });
      groups.get(key)!.ids.push(o.id);
    });
    for (const { c, ids } of groups.values()) await prisma.order.updateMany({ where: { id: { in: ids } }, data: { adProvider: c.provider, adCampaignId: c.campaignId, adCampaignName: c.campaignName } });
  }

  // ---- orders in every working status: new website orders, a possible duplicate, holds with a follow-up date,
  //      confirmation calls, packing at the warehouse, an imported order, and after-sale work ----
  const { createOrder, setOrderStatus } = await import("../src/services/orders.ts");
  const { openExchange, updateExchange, createRefund, payRefund } = await import("../src/services/aftersale.ts");
  {
    const white = (await prisma.productVariant.findFirstOrThrow({ where: { productId: earbuds, name: "White" } })).id;
    const item = (sku: string, quantity: number) => ({ productId: skuIds[sku], quantity, ...(sku === "TWS-PRO" ? { variantId: white } : {}) });
    const dated: [string, Date][] = [];
    const place = async (who: string, phone: string, address: string, minutesAgo: number, items: [string, number][], extra: Partial<Parameters<typeof createOrder>[0]>) => {
      const known = await prisma.contact.findFirst({ where: { workspaceId: W, phone } });
      const c = known ?? (await prisma.contact.create({ data: { workspaceId: W, name: who, phone, address, source: extra.source === "STOREFRONT" ? "Website" : extra.channelType === "INSTAGRAM" ? "Instagram" : extra.channelType === "WHATSAPP" ? "WhatsApp" : "Facebook page", firstContactAt: new Date(now - minutesAgo * 60_000) } }));
      const o = await createOrder({ workspaceId: W, contactId: c.id, customerName: who, phone, address, items: items.map(([sku, q]) => item(sku, q)), actorType: "SYSTEM", ...extra });
      dated.push([o.id, new Date(now - minutesAgo * 60_000)]);
      return o;
    };
    const metaAd = campaigns.find((c) => c.provider === "meta");
    const web = { source: "STOREFRONT" as const, status: "UNPROCESSED" as const, eventNote: "Placed on the website" };

    // New on the website, nobody has looked yet. The first came from a Facebook ad, after an abandoned cart.
    await place("Sabbir Rahman", "01711-300401", "Sector 7, Uttara, Dhaka", 25, [["TWS-PRO", 1]], { ...web, cartToken: "cart_demo_sabbir", ad: metaAd ? { provider: "meta", campaignId: metaAd.campaignId, campaignName: metaAd.campaignName } : null });
    await place("Mahmuda Khatun", "01811-300402", "Khalishpur, Khulna", 50, [["PB-20K", 1], ["CBL-C1", 1]], web);
    // The same phone ordered again ten minutes later: flagged as a possible duplicate of the one before.
    await place("Mahmuda Khatun", "01811-300402", "Khalishpur, Khulna", 40, [["PB-20K", 1]], web);
    // Taken from a Facebook comment, waiting for the customer to confirm. The first automatic call wasn't answered.
    const pending = await place("Tahmid Hasan", "01911-300403", "Mirpur 2, Dhaka", 180, [["GAN-65", 1]], { channelType: "MESSENGER", origin: "comment", status: "PENDING", actorType: "HUMAN", actorId: rahat.id, eventNote: "Taken from a Facebook comment" });
    // On hold, each with a reason and a day to look at it again.
    const later = await place("Sharmin Nahar", "01611-300404", "Zindabazar, Sylhet", 26 * 60, [["TWS-PRO", 1]], { channelType: "INSTAGRAM", origin: "chat", status: "ON_HOLD", actorType: "HUMAN", actorId: users[2].id, eventNote: "Taken in an Instagram chat" });
    await prisma.order.update({ where: { id: later.id }, data: { holdReason: "Wants it delivered after the 25th, when salary comes", followUpAt: new Date(now + 2 * 86400_000) } });
    const advance = await place("Imran Kabir", "01511-300405", "Agrabad, Chattogram", 2 * 24 * 60, [["PB-20K", 3]], { channelType: "WHATSAPP", origin: "chat", status: "ON_HOLD", actorType: "HUMAN", actorId: rahat.id, eventNote: "Taken on WhatsApp" });
    await prisma.order.update({ where: { id: advance.id }, data: { holdReason: "Three power banks outside Dhaka: waiting for the delivery charge by bKash first", followUpAt: new Date(now - 3600_000) } });
    // Website orders the confirmation call settled: one pressed 1, one pressed 2.
    const yes = await place("Rokeya Begum", "01311-300406", "Dhanmondi 27, Dhaka", 5 * 60, [["CBL-C1", 3]], web);
    await setOrderStatus(W, yes.id, "CONFIRMED", { type: "SYSTEM" }, "Customer pressed 1 on the confirmation call (demo line)");
    const no = await place("Liton Mia", "01811-300408", "Fatullah, Narayanganj", 6 * 60, [["TWS-PRO", 1]], web);
    await setOrderStatus(W, no.id, "CANCELLED", { type: "SYSTEM" }, "Customer pressed 2 on the confirmation call (demo line)");
    // Being packed at the warehouse.
    const packing = await place("Shafiq Ahmed", "01711-300407", "Chowrasta, Gazipur", 8 * 60, [["PB-20K", 1], ["CBL-C1", 2]], { channelType: "MESSENGER", status: "CONFIRMED", actorType: "AI", eventNote: "Order placed in Messenger", locationId: locs.store.id });
    await setOrderStatus(W, packing.id, "PACKING", { type: "HUMAN", id: rahat.id }, "Packing at Tejgaon warehouse");
    // Brought over from the old website with the order import.
    await place("Tasnim Ara", "01911-300409", "Banasree, Dhaka", 30 * 60, [["GAN-65", 1]], { source: "STOREFRONT", status: "CONFIRMED", actorType: "HUMAN", actorId: ayesha.id, externalRef: "WC-5812", eventNote: "Imported from the old website (orders CSV)" });

    // The automatic calls behind those orders.
    const calls: [typeof pending, "COMPLETED" | "NO_ANSWER", string | null, string | null, number, number][] = [[yes, "COMPLETED", "1", "Confirmed by keypress", 34, 290], [no, "COMPLETED", "2", "Cancelled by keypress", 28, 350], [pending, "NO_ANSWER", null, null, 0, 170]];
    for (const [o, status, digits, outcome, dur, minAgo] of calls) {
      const at = new Date(now - minAgo * 60_000);
      await prisma.call.create({ data: { workspaceId: W, integrationId: line.id, provider: "demo", direction: "OUT", status, fromNumber: "09610-000900", toNumber: o.phone ?? "", contactId: o.contactId, purpose: "confirm_order", orderId: o.id, auto: true, attempt: 1, digits, outcome, startedAt: at, answeredAt: status === "COMPLETED" ? new Date(at.getTime() + 6000) : null, endedAt: new Date(at.getTime() + 6000 + dur * 1000), durationSec: dur } });
    }

    // Put each order's time and timeline where it would really be.
    for (const [id, at] of dated) {
      await prisma.order.update({ where: { id }, data: { createdAt: at } });
      const evs = await prisma.orderEvent.findMany({ where: { orderId: id }, orderBy: { createdAt: "asc" } });
      for (const [i, e] of evs.entries()) await prisma.orderEvent.update({ where: { id: e.id }, data: { createdAt: new Date(at.getTime() + (i * (now - at.getTime())) / (evs.length + 1)) } });
    }

    // After sale. Order 1040: the left earbud stopped charging and was replaced, then she asked to swap for a power bank.
    const o1040 = await prisma.order.findFirstOrThrow({ where: { workspaceId: W, number: 1040 } });
    const ex1 = await openExchange(W, o1040.id, { returnItems: [{ productId: earbuds, quantity: 1 }], newItems: [{ productId: earbuds, quantity: 1 }], reason: "Left earbud does not charge" }, rahat.id);
    await updateExchange(W, ex1.id, { status: "SENT", trackingCode: "SF-EX-1040-1" }, rahat.id);
    await updateExchange(W, ex1.id, { status: "COMPLETED" }, rahat.id);
    const ex2 = await openExchange(W, o1040.id, { returnItems: [{ productId: earbuds, quantity: 1 }], newItems: [{ productId: skuIds["PB-20K"], quantity: 1 }], reason: "Wants a power bank instead; pays the difference", deliveryChargePaisa: 6000 }, rahat.id);
    await updateExchange(W, ex2.id, { status: "SENT", trackingCode: "SF-EX-1040-2" }, rahat.id);
    // Order 1037 was paid by bKash and came back: the price is owed back, the delivery charge is kept.
    const o1037 = await prisma.order.update({ where: { workspaceId_number: { workspaceId: W, number: 1037 } }, data: { paymentStatus: "PAID", paidPaisa: 326000 } });
    await createRefund(W, { orderId: o1037.id, amountPaisa: o1037.subtotalPaisa, reason: "Order #1037 returned after bKash payment; delivery charge kept" }, ayesha.id);
    // A past power bank swapped for a cheaper charger: the difference is owed back (added by the exchange itself).
    const pbName = skuInfo["PB-20K"].name;
    const [swap, damaged] = await prisma.order.findMany({ where: { workspaceId: W, number: { lt: 1000 }, status: "DELIVERED", items: { some: { name: pbName } } }, orderBy: { createdAt: "desc" }, take: 2 });
    const ex3 = await openExchange(W, swap.id, { returnItems: [{ productId: skuIds["PB-20K"], quantity: 1 }], newItems: [{ productId: skuIds["GAN-65"], quantity: 1 }], reason: "Wanted a charger, not a power bank" }, users[2].id);
    await updateExchange(W, ex3.id, { status: "COMPLETED" }, users[2].id);
    // A partial refund for a damaged box, already paid back.
    const paid = await createRefund(W, { orderId: damaged.id, amountPaisa: 20000, reason: "Box arrived damaged: partial refund", method: "bkash" }, ayesha.id);
    await payRefund(W, paid.id, { method: "bkash", reference: "BKX7Q2M9" }, ayesha.id);
  }

  // Counter sales over the last three weeks, and one open register today.
  const pid = (sku: string) => prisma.product.findFirstOrThrow({ where: { workspaceId: W, sku } }).then((p) => p.id);
  const [pb, cbl, gan] = [await pid("PB-20K"), await pid("CBL-C1"), await pid("GAN-65")];
  const sales: [number, { productId: string; quantity: number }[], "cash" | "card" | "bkash", number][] = [
    [19, [{ productId: pb, quantity: 1 }], "cash", 2500], [16, [{ productId: cbl, quantity: 3 }], "bkash", 1050], [13, [{ productId: gan, quantity: 1 }, { productId: cbl, quantity: 1 }], "card", 2000],
    [9, [{ productId: pb, quantity: 2 }], "cash", 5000], [6, [{ productId: cbl, quantity: 2 }], "cash", 1000], [3, [{ productId: pb, quantity: 1 }, { productId: cbl, quantity: 1 }], "bkash", 2800],
  ];
  for (const [daysAgo, items, method, amount] of sales) {
    const res = await ringUp({ workspaceId: W, userId: rahat.id, items, payments: [{ method, amountPaisa: amount * 100 }] });
    const at = new Date(now - daysAgo * 86400_000);
    await prisma.order.update({ where: { id: res.orderId }, data: { createdAt: at } });
    await prisma.payment.updateMany({ where: { orderId: res.orderId }, data: { createdAt: at, paidAt: at } });
  }
  await openShift(W, rahat.id, 200000);
  await ringUp({ workspaceId: W, userId: rahat.id, items: [{ productId: cbl, quantity: 2 }], payments: [{ method: "cash", amountPaisa: 100000 }], customer: { name: "Arif Chowdhury", phone: "01711-555666" } });

  // Running costs for profit and loss: this month and last month.
  const firstOfMonth = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 2);
  const lastMonth = new Date(new Date(now).getFullYear(), new Date(now).getMonth() - 1, 2);
  for (const at of [lastMonth, firstOfMonth]) {
    await prisma.expense.createMany({
      data: [
        { workspaceId: W, category: "Packaging", amountPaisa: 350000, note: "Boxes and bubble wrap", spentAt: new Date(at.getTime() + 3 * 86400_000), createdById: ayesha.id },
        { workspaceId: W, category: "Utilities", amountPaisa: 270000, note: "Electricity bill", spentAt: new Date(at.getTime() + 4 * 86400_000), createdById: ayesha.id },
      ],
    });
  }
  // Rent, internet and software come in every month by themselves (monthly bills); salaries come from payroll.
  const startMonth = prevMonth(prevMonth(thisMonth(ws.timezone)));
  await prisma.recurringCost.createMany({
    data: [
      { workspaceId: W, name: "Shop rent", category: "Rent", amountPaisa: 2500000, dayOfMonth: 1, startMonth, vendor: "Motalib Plaza" },
      { workspaceId: W, name: "Internet", category: "Utilities", amountPaisa: 150000, dayOfMonth: 5, startMonth, vendor: "Link3" },
      { workspaceId: W, name: "Dakghor Growth plan", category: "Software", amountPaisa: 249000, dayOfMonth: 10, startMonth },
    ],
  });
  await postRecurringCosts(W);

  // ---- team and payroll: last month is paid, this month is left for you to make ----
  const joined = new Date(now - 200 * 86400_000);
  await prisma.employee.createMany({
    data: [
      { workspaceId: W, name: "Rahat Hossain", title: "Customer care", department: "Sales", userId: rahat.id, phone: "01700-000701", joinedAt: joined, salaryType: "monthly", baseSalaryPaisa: 1800000, allowancePaisa: 150000, commissionPerOrderPaisa: 2000, payMethod: "bkash", payAccount: "01700-000701" },
      { workspaceId: W, name: "Mitu Das", title: "Customer care", department: "Sales", userId: users[2].id, phone: "01700-000702", joinedAt: joined, salaryType: "monthly", baseSalaryPaisa: 1600000, allowancePaisa: 100000, commissionPerOrderPaisa: 2000, payMethod: "nagad", payAccount: "01700-000702" },
      { workspaceId: W, name: "Jamal Uddin", title: "Packing and delivery", department: "Warehouse", phone: "01700-000703", joinedAt: joined, salaryType: "daily", baseSalaryPaisa: 70000, payMethod: "cash" },
    ],
  });
  const jamal = await prisma.employee.findFirstOrThrow({ where: { workspaceId: W, name: "Jamal Uddin" } });
  const run = await createPayroll(W, prevMonth(thisMonth(ws.timezone)), ayesha.id, 26);
  await prisma.payrollRun.update({ where: { id: run.id }, data: { status: "approved" } });
  for (const slip of await prisma.payslip.findMany({ where: { runId: run.id } })) await payPayslip(W, slip.id, undefined, ayesha.id);
  // An advance given this month, taken back from this month's salary.
  await prisma.salaryAdvance.create({ data: { workspaceId: W, employeeId: jamal.id, amountPaisa: 200000, givenAt: new Date(now - 3 * 86400_000), note: "Eid" } });

  // A published website from the gadget template, with pictures, a landing page and some visits.
  const t = templateOf("gadget");
  const withPictures = (blocks: any[]) =>
    blocks.map((b) =>
      b.type === "hero" ? { ...b, props: { ...b.props, image: PRODUCT_IMAGES["PB-20K"][0] } } : b.type === "image-text" ? { ...b, props: { ...b.props, image: "https://images.unsplash.com/photo-1556740738-b6a63e27c4df?w=1200" } } : b.type === "gallery" ? { ...b, props: { ...b.props, images: Object.values(PRODUCT_IMAGES).flat().slice(0, 6).join("\n") } } : b,
    );
  const landing = LANDING(ws.name).map((b) => (b.type === "hero" ? { ...b, props: { ...b.props, image: PRODUCT_IMAGES["GAN-65"][0] } } : b.type === "product-highlight" || b.type === "order-form" ? { ...b, props: { ...b.props, sku: "GAN-65" } } : b));
  const sitePages = [...t.pages(ws.name).map((pg) => ({ ...pg, blocks: withPictures(pg.blocks) })), { path: "/charger-offer", title: "Charger offer", blocks: landing }];
  const site = await prisma.site.create({
    data: {
      workspaceId: W, name: ws.name, slug: "example-gadget", theme: t.theme as any, publishedAt: new Date(),
      settings: { whatsapp: "8801700000900", messenger: "examplegadgethouse", chatButton: true } as any,
      pages: {
        create: sitePages.map((pg, i) => ({
          path: pg.path, title: pg.title, blocks: pg.blocks as any, publishedBlocks: pg.blocks as any, sort: i, showInNav: pg.path !== "/charger-offer",
          seoDescription: pg.path === "/" ? "Original gadgets in Dhaka: power banks, chargers, earbuds. Cash on delivery all over Bangladesh." : null,
        })),
      },
    },
  });
  const visitRows = [];
  for (let d = 0; d < 30; d++) {
    const day = new Date(new Date(Date.now() - d * 86400_000).toISOString().slice(0, 10));
    const wave = 1 + Math.sin(d / 3) * 0.3;
    for (const [path, base] of [["/", 140], ["/shop", 60], ["/charger-offer", 95], ["/about", 12], ["/p", 45]] as const) visitRows.push({ siteId: site.id, path, day, views: Math.round(base * wave + ((d * 7 + base) % 17)) });
  }
  await prisma.siteVisit.createMany({ data: visitRows });

  // ---- automation: ready-made rules, and the planner ----
  let pos = 1;
  for (const key of ["welcome", "away", "price", "spam", "shipped", "delivered", "human"]) {
    const r = RULE_TEMPLATES.find((x) => x.key === key)!.rule;
    await prisma.automationRule.create({ data: { workspaceId: W, name: r.name, trigger: r.trigger, match: r.match ?? "any", keywords: r.keywords ?? [], config: (r.config ?? {}) as any, actions: r.actions as any, stopAi: r.stopAi ?? true, position: pos++, runCount: [42, 18, 67, 9, 31, 24, 5][pos - 2], lastRunAt: new Date(Date.now() - pos * 3_600_000), enabled: key !== "away" } });
  }
  const fb = channels.messenger.id, ig = channels.instagram.id;
  const at = (days: number, hh: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, 0, 0, 0); return d; };
  const planned: { caption: string; media: string[]; ch: string[]; status: string; when: Date; sku?: string; reel?: boolean }[] = [
    { caption: "⚡ GaN 65W charger is back! Laptop, phone and earbuds at once.\n💰 ৳1,650 · Cash on delivery\n📩 Comment “price” for details", media: PRODUCT_IMAGES["GAN-65"], ch: [fb, ig], status: "SCHEDULED", when: at(1, 21), sku: "GAN-65" },
    { caption: "Weekend deal: power bank + cable for ৳2,650 🔋\nOnly this Friday and Saturday.", media: [PRODUCT_IMAGES["PB-20K"][1]], ch: [fb], status: "SCHEDULED", when: at(3, 20), sku: "PB-20K" },
    { caption: "Smart watch S2 is coming back next week ⌚ Comment “notify” and we will message you first.", media: [PRODUCT_IMAGES["WCH-S2"][0]], ch: [fb, ig], status: "SCHEDULED", when: at(6, 13), sku: "WCH-S2" },
    { caption: "65W GaN charger: laptop + phone + earbuds, all at once ⚡ Watch the test.", media: [], ch: [ig, channels.tiktok.id, channels.youtube.id, channels.messenger2.id], status: "SCHEDULED", when: at(2, 20), sku: "GAN-65", reel: true },
    { caption: "Customer review of the week ❤️ “Delivered next day, well packed.” Thank you Nusrat!", media: [], ch: [fb], status: "DRAFT", when: at(0, 0) },
  ];
  for (const p of planned) {
    const productId = p.sku ? products[Object.keys(products).find((n) => n.includes(p.sku === "GAN-65" ? "GaN" : p.sku === "PB-20K" ? "Power bank" : "Smart watch"))!] : null;
    const reel = p.reel ? { format: "reel", videoUrl: "https://videos.example.com/gan65-test.mp4", collaborators: ["@techreview.bd"], mentions: ["@ankerbangladesh"], firstComment: "Order: inbox us or WhatsApp 01700-000900. Cash on delivery 🚚", perChannel: { [channels.tiktok.id]: { caption: "65W GaN test ⚡ #gadget #charger #bangladesh" } } } : {};
    await prisma.scheduledPost.create({ data: { workspaceId: W, caption: p.caption, mediaUrls: p.media, channelIds: p.ch, productId, status: p.status, scheduledAt: p.status === "SCHEDULED" ? p.when : null, createdById: ayesha.id, ...reel } });
  }
  // Two posts that already went out through the planner, so the calendar has history.
  for (const [i, days] of [[0, -2], [1, -5]] as const) {
    const sku = i ? "CBL-C1" : "TWS-PRO";
    const caption = i ? "Braided Type-C cable, 60W, ৳350. Buy 3 get free delivery 🚚" : "Earbuds Pro in white are here 🎧 30 hours of battery. ৳1,850, cash on delivery.";
    const sp = await prisma.scheduledPost.create({ data: { workspaceId: W, caption, mediaUrls: [PRODUCT_IMAGES[sku][0]], channelIds: [fb, ig], status: "PUBLISHED", scheduledAt: at(days, 21), publishedAt: at(days, 21), createdById: ayesha.id } });
    const results = [];
    for (const [ch, chId] of [["fb", fb], ["ig", ig]] as const) {
      const post = await prisma.post.create({ data: { workspaceId: W, channelId: chId, externalId: `demo_planned_${i}_${ch}`, title: caption.slice(0, 60), caption, mediaUrl: PRODUCT_IMAGES[sku][0], postedAt: at(days, 21), scheduledPostId: sp.id, reach: 2400 + i * 900 + (ch === "ig" ? 700 : 0), likes: 140 + i * 40, shares: 9 + i } });
      results.push({ channelId: chId, ok: true, postId: post.id, externalId: post.externalId });
    }
    await prisma.scheduledPost.update({ where: { id: sp.id }, data: { results } });
  }

  // ---- staff logins with their own access, made by the owner ----
  const { PRESETS } = await import("../src/services/permissions.ts");
  await prisma.membership.updateMany({ where: { workspaceId: W, userId: { in: [rahat.id, users[2].id] } }, data: { title: "Customer care" } });
  await prisma.membership.updateMany({ where: { workspaceId: W, userId: ayesha.id }, data: { title: "Owner", lastSeenAt: new Date() } });
  for (const [name, email, key, phone, seen] of [
    ["Sumi Akter", "care@example.com", "care", "01700-000704", 0.2],
    ["Nayeem Rahman", "content@example.com", "content", "01700-000705", 5],
    ["Kawsar Alam", "counter@example.com", "sales", "01700-000706", 26],
  ] as const) {
    const p = PRESETS.find((x) => x.key === key)!;
    const u = await prisma.user.upsert({ where: { email }, create: { name, email, phone, passwordHash: hash }, update: { name, passwordHash: hash } });
    await prisma.membership.create({ data: { userId: u.id, workspaceId: W, role: p.role, title: p.label, permissions: p.permissions as any, createdById: ayesha.id, lastSeenAt: new Date(now - seen * 3600_000), createdAt: new Date(now - 40 * 86400_000) } });
  }

  // ---- inquiries from shoppers and companies ----
  const inquiries: { type: "customer" | "corporate"; name: string; company?: string; phone: string; email?: string; products: string; quantity?: number; budget?: number; neededIn?: number; message: string; details?: Record<string, string>; status: string; source: string; hoursAgo: number; assignee?: string; quote?: number; notes?: string }[] = [
    { type: "corporate", name: "Farhana Haque", company: "Northwind Software Ltd", phone: "01711-400501", email: "farhana.haque@example.com", products: "Power bank 20000mAh with our logo printed", quantity: 120, budget: 260000, neededIn: 20, message: "We want to give a power bank to every employee for our 10th anniversary. Can you print our logo on them? Please send a quotation with delivery to our Gulshan office.", details: { "Delivery city": "Dhaka (Gulshan 2)", Branding: "Logo print, one colour", "VAT invoice": "Yes" }, status: "QUOTED", source: "website", hoursAgo: 72, assignee: ayesha.id, quote: 252000, notes: "Quoted ৳2,100 each including printing. Call back Thursday." },
    { type: "corporate", name: "Mizanur Rahman", company: "Green Valley School", phone: "01811-400502", email: "admin@greenvalley.example.org", products: "Type-C cables and 65W chargers for the computer lab", quantity: 60, budget: 90000, neededIn: 35, message: "We are setting up a new computer lab and need 40 cables and 20 chargers. Do you give a school discount? We need a proper bill.", details: { "Delivery city": "Mymensingh", "Payment": "Bank transfer after delivery" }, status: "IN_PROGRESS", source: "phone", hoursAgo: 26, assignee: rahat.id },
    { type: "customer", name: "Ruma Akter", phone: "01911-400503", products: "Smart watch S2, black", quantity: 1, message: "When will the S2 watch be back in stock? I want the black one. Please let me know as soon as it comes.", status: "NEW", source: "website", hoursAgo: 5 },
    { type: "customer", name: "Asif Iqbal", phone: "01611-400504", email: "asif.iqbal@example.com", products: "Earbuds Pro × 2 and a power bank", quantity: 3, budget: 6000, message: "Is there a discount if I buy two earbuds and a power bank together? Delivery to Rangpur.", status: "NEW", source: "chat", hoursAgo: 0.7 },
    { type: "corporate", name: "Rezaul Karim", company: "Karim Telecom (reseller)", phone: "01511-400506", products: "Braided Type-C cables, wholesale", quantity: 500, budget: 120000, message: "I run a mobile accessories shop in Bogura. What is your wholesale price for 500 cables? Monthly orders if the quality is good.", details: { "Delivery city": "Bogura", "Repeat order": "Monthly" }, status: "WON", source: "website", hoursAgo: 9 * 24, assignee: ayesha.id, quote: 115000, notes: "First 500 sent. Added to the allow list." },
    { type: "corporate", name: "Shahana Parvin", company: "Bright Events", phone: "01511-400505", products: "Power banks to rent at events", quantity: 40, message: "We need 40 power banks for a three-day trade fair. Do you rent, or only sell?", status: "LOST", source: "website", hoursAgo: 12 * 24, notes: "Only wanted to rent." },
  ];
  for (const [i, q] of inquiries.entries()) {
    const at = new Date(now - q.hoursAgo * 3600_000);
    await prisma.inquiry.create({
      data: {
        workspaceId: W, number: i + 1, type: q.type, name: q.name, company: q.company ?? null, phone: q.phone, email: q.email ?? null, products: q.products, quantity: q.quantity ?? null,
        budgetPaisa: q.budget ? q.budget * 100 : null, neededBy: q.neededIn ? new Date(now + q.neededIn * 86400_000) : null, message: q.message, details: q.details ?? {}, status: q.status,
        assigneeId: q.assignee ?? null, source: q.source, quoteAmountPaisa: q.quote ? q.quote * 100 : null, notes: q.notes ?? null, createdAt: at, updatedAt: at,
      },
    });
  }

  // ---- website carts left before paying ----
  // Same shape the website saves, so "Send reminder" refills the cart with these lines.
  const whiteBuds = (await prisma.productVariant.findFirstOrThrow({ where: { productId: earbuds, name: "White" } })).id;
  const cartOf = (items: [string, number][]) => {
    const lines = items.map(([sku, quantity]) => {
      const variantId = sku === "TWS-PRO" ? whiteBuds : null;
      return { productId: skuIds[sku], variantId, sku, name: variantId ? `${skuInfo[sku].name} (White)` : skuInfo[sku].name, quantity, unitPricePaisa: skuInfo[sku].pricePaisa };
    });
    return { items: lines, subtotalPaisa: lines.reduce((n, l) => n + l.quantity * l.unitPricePaisa, 0) };
  };
  const sabbir = await prisma.order.findFirstOrThrow({ where: { workspaceId: W, cartToken: "cart_demo_sabbir" } });
  const carts: { token: string; name?: string; phone?: string; address?: string; items: [string, number][]; status: string; hoursAgo: number; remindedHoursAgo?: number; orderId?: string }[] = [
    { token: "cart_demo_1", name: "Jannatul Ferdous", phone: "01711-500601", address: "Mohakhali DOHS, Dhaka", items: [["TWS-PRO", 1], ["CBL-C1", 1]], status: "OPEN", hoursAgo: 0.6 },
    { token: "cart_demo_2", phone: "01811-500602", items: [["PB-20K", 2]], status: "OPEN", hoursAgo: 3 },
    { token: "cart_demo_3", name: "Habib Ullah", phone: "01911-500603", address: "Feni Sadar", items: [["GAN-65", 1]], status: "REMINDED", hoursAgo: 26, remindedHoursAgo: 20 },
    { token: "cart_demo_sabbir", name: "Sabbir Rahman", phone: "01711-300401", address: "Sector 7, Uttara, Dhaka", items: [["TWS-PRO", 1]], status: "RECOVERED", hoursAgo: 5, remindedHoursAgo: 1, orderId: sabbir.id },
    { token: "cart_demo_5", name: "Monir Hossain", phone: "01611-500605", items: [["WCH-S2", 1]], status: "LOST", hoursAgo: 9 * 24, remindedHoursAgo: 8 * 24 },
  ];
  for (const c of carts) {
    const at = new Date(now - c.hoursAgo * 3600_000);
    await prisma.abandonedCart.create({ data: { workspaceId: W, siteId: site.id, token: c.token, name: c.name ?? null, phone: c.phone ?? null, address: c.address ?? null, ...cartOf(c.items), status: c.status, orderId: c.orderId ?? null, remindedAt: c.remindedHoursAgo ? new Date(now - c.remindedHoursAgo * 3600_000) : null, lastActivityAt: at, createdAt: at } });
  }

  // ---- product reviews: published, waiting for a check, and one hidden spam ----
  const reviews: [string, string, number, string, string, boolean, number, string?][] = [
    ["PB-20K", "Shirin Sultana", 5, "Charges my phone four times, as promised. Delivery to Cumilla took two days.", "APPROVED", true, 20, "Thank you, apu! Enjoy the power bank."],
    ["TWS-PRO", "Farzana Akter", 4, "Sound is great. The left earbud had a problem but they replaced it within two days.", "APPROVED", true, 6],
    ["GAN-65", "Kamrul Hasan", 5, "Charges my laptop and phone together, and it doesn't get hot.", "APPROVED", true, 30],
    ["CBL-C1", "Tanvir Ahmed", 3, "Good cable, but delivery to Chattogram took four days.", "PENDING", true, 10],
    ["WCH-S2", "Nabila Khan", 4, "Battery lasts about twelve days. The strap could be better.", "PENDING", false, 30],
    ["PB-20K", "Cheap Deals BD", 1, "Fake product!!! Buy from our page instead, half price", "HIDDEN", false, 50],
  ];
  for (const [sku, name, rating, text, status, verified, hoursAgo, reply] of reviews) {
    await prisma.review.create({ data: { workspaceId: W, productId: skuIds[sku], name, rating, text, status, verified, reply: reply ?? null, createdAt: new Date(now - hoursAgo * 3600_000) } });
  }

  // ---- block and allow lists, and the parcel history that got a number blocked ----
  const { normalizeValue } = await import("../src/services/checkout.ts");
  {
    const bablu = await prisma.contact.create({ data: { workspaceId: W, name: "Bablu Mia", phone: "01700-000999", address: "Savar, Dhaka", source: "Facebook page", firstContactAt: new Date(now - 70 * 86400_000) } });
    for (const [k, daysAgo] of [[0, 62], [1, 41], [2, 18]] as const) {
      const at = new Date(now - daysAgo * 86400_000);
      await prisma.order.create({
        data: {
          workspaceId: W, number: 90 + k, contactId: bablu.id, channelType: "MESSENGER", origin: "chat", status: "RETURNED", paymentMode: "COD", customerName: "Bablu Mia", phone: "01700-000999", address: "Savar, Dhaka",
          subtotalPaisa: 245000, deliveryChargePaisa: 6000, totalPaisa: 251000, courierProvider: "steadfast", trackingCode: `SF-R-${90 + k}`, courierFeePaisa: 6000, createdByType: "AI", createdAt: at,
          items: { create: [{ name: skuInfo["PB-20K"].name, quantity: 1, unitPricePaisa: 245000, unitCostPaisa: 178000, productId: skuIds["PB-20K"] }] },
          events: { create: [{ status: "CONFIRMED", actorType: "AI", note: "Order placed", createdAt: at }, { status: "RETURNED", actorType: "SYSTEM", note: "Steadfast: customer refused the parcel", createdAt: new Date(at.getTime() + 2 * 86400_000) }] },
        },
      });
    }
    const list: [string, string, string, string][] = [
      ["block", "phone", "01700-000999", "Refused three parcels in a row"],
      ["block", "phone", "01811-777123", "Fake orders with wrong addresses"],
      ["block", "email", "cheapdeals.bd@example.net", "Posts spam reviews"],
      ["allow", "phone", "01511-400506", "Wholesale reseller (Karim Telecom), always pays"],
      ["allow", "phone", "01711-400501", "Corporate buyer (Northwind Software)"],
    ];
    for (const [l, kind, value, reason] of list) await prisma.customerList.create({ data: { workspaceId: W, list: l, kind, value: normalizeValue(kind, value), reason, createdById: ayesha.id } });
  }

  // ---- settings: confirmation calls on (demo line), and the shop's usual print size ----
  const { saveSection } = await import("../src/services/settings.ts");
  await saveSection(W, "autoCall", { enabled: true, agentNumber: "01700-000900", delayMinutes: 5 });
  await saveSection(W, "print", { defaultSize: "a5", footer: "Thank you for shopping with Example Gadget House! Exchange within 7 days with the box." });

  // ---- voice messages: one already transcribed, one waiting for the Transcribe button ----
  {
    const voice = (seconds: number) => [{ type: "audio", url: "https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg", mime: "audio/ogg", duration: seconds }];
    const done = new Date(now - 14 * 60_000), waiting = new Date(now - 6 * 60_000);
    const said = "ভাইয়া, আমার চার্জারটা এখনো আসেনি। ট্র্যাকিং নম্বরটা একটু পাঠাবেন? আর আরও দুইটা কেবল লাগবে।";
    await prisma.message.create({ data: { workspaceId: W, conversationId: convIds.c3, channelId: channels.whatsapp.id, direction: "IN", senderType: "CUSTOMER", type: "AUDIO", text: null, media: voice(12), externalId: "seed_c3_voice", deliveryStatus: "RECEIVED", createdAt: done, meta: { transcript: { text: said, lang: "bn", provider: "demo", seconds: 12, at: new Date(done.getTime() + 90_000).toISOString(), byId: rahat.id } } } });
    await prisma.message.create({ data: { workspaceId: W, conversationId: convIds.c2, channelId: channels.instagram.id, direction: "IN", senderType: "CUSTOMER", type: "AUDIO", text: null, media: voice(9), externalId: "seed_c2_voice", deliveryStatus: "RECEIVED", createdAt: waiting } });
    await prisma.conversation.update({ where: { id: convIds.c3 }, data: { lastMessageAt: done, lastMessagePreview: `🎤 ${said}`.slice(0, 140), unreadCount: 1 } });
    await prisma.conversation.update({ where: { id: convIds.c2 }, data: { lastMessageAt: waiting, lastMessagePreview: "🎤 Voice message", unreadCount: 3 } });
  }

  await ensureDefaultTags(W);
  console.log(`Seeded "${ws.name}" (workspace id ${W}). Sign in as ayesha@example.com / password123`);
  console.log(`Staff logins (same password): care@example.com (customer care), content@example.com (content poster), counter@example.com (sales counter)`);
  console.log(`Website: /s/example-gadget`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
