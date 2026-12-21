import type { AiProvider, CatalogItem, ReplyContext, ReplyDecision } from "./types.ts";
import { detectLang } from "../lib/lang.ts";
import { formatTaka, fromBanglaDigits } from "../lib/money.ts";

/**
 * Rule-based stand-in for the LLM, used when no ANTHROPIC_API_KEY is set.
 * It follows the same contract as the real provider, so the whole pipeline (orders, leads, handoff) can be tested for free.
 */
const has = (t: string, re: RegExp) => re.test(t.toLowerCase());
const RE = {
  price: /দাম|দাম কত|price|dam\b|koto|কত টাকা|how much/,
  stock: /stock|ache\?|আছে\?|available|color|colour|কালার/,
  delivery: /delivery|ডেলিভারি|deliver|courier|কুরিয়ার|কবে পাব|kobe pabo|পৌঁছা|pouch/,
  yes: /^(হ্যাঁ|হ্যা|জি|ji|hae|haan|yes|ok|okay|ঠিক আছে|thik ache|পাঠিয়ে দিন|pathiye din|nibo|নিব|order kor|অর্ডার কর)/,
  complaint: /কাজ করছে না|নষ্ট|বাজে|faulty|broken|not working|kaj korche na|fake|refund|ফেরত|খারাপ|angry|worst/,
  discount: /discount|ডিসকাউন্ট|wholesale|হোলসেল|কম দাম|kom dam|bulk|\d{2,}\s*(pcs|pieces|ta|টা)/,
  status: /order\s*\d{3,}|অর্ডার\s*[০-৯\d]{3,}|tracking|ট্র্যাকিং|kobe pabo|কবে পাব/,
  greet: /^(hi|hello|salam|আসসালামু|সালাম|assalamu)/,
};

function findProduct(text: string, catalog: CatalogItem[]): CatalogItem | undefined {
  const t = text.toLowerCase();
  const words: Record<string, string[]> = {
    power: ["power bank", "পাওয়ার ব্যাংক", "powerbank"],
    earbud: ["earbud", "ইয়ারবাড", "tws"],
    charger: ["charger", "চার্জার", "gan"],
    cable: ["cable", "ক্যাবল", "type-c", "টাইপ-সি"],
    watch: ["watch", "ঘড়ি", "ওয়াচ"],
  };
  return (
    catalog.find((p) => t.includes(p.sku.toLowerCase()) || t.includes(p.name.toLowerCase())) ??
    catalog.find((p) => Object.values(words).some((ws) => ws.some((w) => t.includes(w)) && ws.some((w) => p.name.toLowerCase().includes(w.split(" ")[0]))))
  );
}

const say = (lang: string, bn: string, banglish: string, en: string) => (lang === "bn" ? bn : lang === "bn-Latn" ? banglish : en);

function empty(lang: ReplyDecision["language"]): ReplyDecision {
  return {
    intent: "other",
    language: lang,
    sentiment: "neutral",
    confidence: 0.8,
    reply: "",
    handoff: false,
    handoffReason: null,
    lead: { capture: false, note: null },
    order: { place: false, items: [], customerName: null, phone: null, address: null, paymentMode: null },
  };
}

function zoneFor(ctx: ReplyContext, address: string) {
  const a = address.toLowerCase();
  return ctx.zones.find((z) => z.keywords.some((k) => a.includes(k.toLowerCase()))) ?? ctx.zones[ctx.zones.length - 1];
}

function dmFor(ctx: { postTitle: string; catalog: CatalogItem[]; zones: ReplyContext["zones"] }, lang: string) {
  const p = findProduct(ctx.postTitle, ctx.catalog);
  const inside = ctx.zones[0];
  const outside = ctx.zones[ctx.zones.length - 1];
  if (!p) return say(lang, "আসসালামু আলাইকুম! কোন প্রোডাক্টটা নিতে চান বলবেন?", "Assalamu alaikum! Kon product ta nite chan bolben?", "Hi! Which product would you like?");
  return say(
    lang,
    `আসসালামু আলাইকুম! ${p.name} এর দাম ${formatTaka(p.pricePaisa, "bn")}। ডেলিভারি চার্জ ঢাকায় ${formatTaka(inside?.chargePaisa ?? 0, "bn")}, ঢাকার বাইরে ${formatTaka(outside?.chargePaisa ?? 0, "bn")}। অর্ডার করবেন?`,
    `Assalamu alaikum! ${p.name} er dam ${formatTaka(p.pricePaisa)}. Delivery Dhakay ${formatTaka(inside?.chargePaisa ?? 0)}, baire ${formatTaka(outside?.chargePaisa ?? 0)}. Order korben?`,
    `Hi! ${p.name} is ${formatTaka(p.pricePaisa)}. Delivery is ${formatTaka(inside?.chargePaisa ?? 0)} inside Dhaka, ${formatTaka(outside?.chargePaisa ?? 0)} outside. Would you like to order?`,
  );
}

export const mockProvider: AiProvider = {
  name: "mock",
  async reply(ctx) {
    const last = [...ctx.transcript].reverse().find((m) => m.from === "customer")?.text ?? "";
    // A message that is only name, phone and address says little about language: use the whole chat.
    const customerText = ctx.transcript.filter((m) => m.from === "customer").map((m) => m.text).join(" ");
    const lang = /01[3-9]\d/.test(fromBanglaDigits(last)) && detectLang(last) === "en" ? detectLang(customerText) : detectLang(last);
    const d = empty(lang);
    const s = ctx.settings;
    // Newest mention wins: walk back through the chat, then the ad the customer came from.
    const texts = [...ctx.transcript].reverse().map((m) => m.text).concat(ctx.adContext ?? "");
    let product: CatalogItem | undefined;
    let variant: string | null = null;
    for (const t of texts) {
      product = findProduct(t, ctx.catalog);
      if (product) break;
    }
    if (product?.variants.length) {
      // The customer's own most recent words decide the variant (e.g. "white ta nibo").
      for (const m of [...ctx.transcript].reverse()) {
        if (m.from !== "customer") continue;
        const hit = product.variants.find((v) => m.text.toLowerCase().includes(v.name.toLowerCase()));
        if (hit) {
          variant = hit.name;
          break;
        }
      }
    }
    const inside = ctx.zones[0];

    if (has(last, RE.complaint)) {
      Object.assign(d, { intent: "complaint", sentiment: "negative", handoff: s.handoffOnComplaint, handoffReason: "complaint about a product" });
      if (!s.handoffOnComplaint) d.reply = say(lang, "দুঃখিত! আমাদের টিম এখনই দেখছে।", "Sorry! Amader team ekhoni dekhche.", "Sorry about that! Our team is looking into it now.");
      return { decision: d, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
    }
    if (has(last, RE.discount)) {
      Object.assign(d, { intent: "discount_request", handoff: s.handoffOnDiscount, handoffReason: "bulk or discount price requested", lead: { capture: true, note: last.slice(0, 120) } });
      return { decision: d, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
    }

    // Name, phone and address in one message after the AI asked for them -> place the order.
    const phone = fromBanglaDigits(last).match(/01[3-9]\d{2}-?\d{6}/)?.[0];
    const askedDetails = ctx.transcript.slice(-3).some((m) => m.from === "ai" && /ঠিকানা|thikana|address/i.test(m.text));
    if (phone && product && (askedDetails || ctx.transcript.length > 2)) {
      const parts = last.split(/[,،\n]/).map((p) => p.trim()).filter(Boolean);
      const name = parts.find((p) => !/\d/.test(p)) ?? ctx.contact.name;
      const address = parts.filter((p) => p !== name && !p.includes(phone.slice(-6))).join(", ") || ctx.contact.address || "";
      if (address) {
        const zone = zoneFor(ctx, address);
        Object.assign(d, {
          intent: "order",
          sentiment: "positive",
          order: { place: true, items: [{ sku: product.sku, variant, quantity: 1 }], customerName: name, phone, address, paymentMode: "COD" },
          reply: say(
            lang,
            `অর্ডার কনফার্ম হয়েছে। ${product.name} ${formatTaka(product.pricePaisa + zone.chargePaisa, "bn")} (ডেলিভারি সহ), ক্যাশ অন ডেলিভারি। ${zone.days ?? ""} এ পৌঁছে যাবে।`,
            `Order confirm hoyeche. ${product.name} ${formatTaka(product.pricePaisa + zone.chargePaisa)} (delivery shoho), cash on delivery.`,
            `Your order is confirmed: ${product.name}, ${formatTaka(product.pricePaisa + zone.chargePaisa)} including delivery, cash on delivery.`,
          ),
        });
        return { decision: d, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
      }
    }

    if (has(last, RE.yes) && product) {
      Object.assign(d, {
        intent: "order",
        sentiment: "positive",
        lead: { capture: true, note: `Wants ${product.name}` },
        reply: say(lang, "ধন্যবাদ! আপনার নাম, ফোন নম্বর আর পুরো ঠিকানাটা দিন, প্লিজ।", "Dhonnobad! Apnar nam, phone number ar puro thikana ta din.", "Thank you! Please send your name, phone number and full address."),
      });
    } else if (has(last, RE.status) && ctx.recentOrders.length) {
      const o = ctx.recentOrders[0];
      Object.assign(d, {
        intent: "order_status",
        reply: say(
          lang,
          `অর্ডার ${o.number} এখন ${o.status}${o.trackingCode ? `, ট্র্যাকিং কোড ${o.trackingCode}` : ""}।`,
          `Order ${o.number} ekhon ${o.status}${o.trackingCode ? `, tracking code ${o.trackingCode}` : ""}.`,
          `Order ${o.number} is ${o.status}${o.trackingCode ? `, tracking code ${o.trackingCode}` : ""}.`,
        ),
      });
    } else if (product && (has(last, RE.price) || has(last, RE.stock))) {
      const stockText = product.stock > 0;
      Object.assign(d, {
        intent: has(last, RE.price) ? "price_question" : "stock_question",
        lead: { capture: true, note: `Asked about ${product.name}` },
        reply: stockText
          ? say(
              lang,
              `${product.name} এর দাম ${formatTaka(product.pricePaisa, "bn")}। ঢাকার ভিতরে ডেলিভারি চার্জ ${formatTaka(inside?.chargePaisa ?? 0, "bn")}, ক্যাশ অন ডেলিভারি আছে। অর্ডার করবেন?`,
              `${product.name} er dam ${formatTaka(product.pricePaisa)}. Dhakar vitore delivery charge ${formatTaka(inside?.chargePaisa ?? 0)}, cash on delivery ache. Order korben?`,
              `${product.name} is ${formatTaka(product.pricePaisa)}. Delivery inside Dhaka is ${formatTaka(inside?.chargePaisa ?? 0)}, cash on delivery available. Shall I place an order?`,
            )
          : say(lang, `${product.name} এখন স্টকে নেই। আসলে জানাবো?`, `${product.name} ekhon stock e nei. Ashle janabo?`, `${product.name} is out of stock right now. Shall I message you when it is back?`),
      });
    } else if (has(last, RE.delivery)) {
      const out = ctx.zones[ctx.zones.length - 1];
      Object.assign(d, {
        intent: "delivery_question",
        reply: say(
          lang,
          `সারা বাংলাদেশে ডেলিভারি দিই। ঢাকার ভিতরে ${formatTaka(inside?.chargePaisa ?? 0, "bn")}, ঢাকার বাইরে ${formatTaka(out?.chargePaisa ?? 0, "bn")}। ক্যাশ অন ডেলিভারি আছে।`,
          `Shara Bangladesh e delivery dei. Dhakar vitore ${formatTaka(inside?.chargePaisa ?? 0)}, baire ${formatTaka(out?.chargePaisa ?? 0)}. Cash on delivery ache.`,
          `We deliver across Bangladesh: ${formatTaka(inside?.chargePaisa ?? 0)} inside Dhaka, ${formatTaka(out?.chargePaisa ?? 0)} outside. Cash on delivery available.`,
        ),
      });
    } else if (has(last, RE.greet)) {
      Object.assign(d, { intent: "greeting", reply: say(lang, "ওয়ালাইকুম আসসালাম! কোন প্রোডাক্ট নিয়ে জানতে চান?", "Walaikum assalam! Kon product niye jante chan?", "Hello! Which product would you like to know about?") });
    } else {
      Object.assign(d, {
        intent: "other",
        confidence: 0.4,
        handoff: s.handoffWhenUnsure,
        handoffReason: "the AI is not sure of the answer",
        reply: s.handoffWhenUnsure ? "" : say(lang, "জি বলুন, কোন প্রোডাক্ট নিয়ে জানতে চান?", "Ji bolun, kon product niye jante chan?", "Sure, which product would you like to know about?"),
      });
    }
    return { decision: d, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
  },

  async comment(ctx) {
    const t = ctx.text.toLowerCase();
    const lang = detectLang(ctx.text);
    const usage = { model: "mock", inputTokens: 0, outputTokens: 0 };
    if (/https?:\/\/|earn|income|click the link|bio|৳\s*\d{2},\d{3}/.test(t)) return { decision: { category: "Spam", language: lang, confidence: 0.95, action: "hide", publicReply: "", sendDm: false, dmText: "" }, usage };
    if (/fake|ভুয়া|faltu|keu kinben na|scam|প্রতারক/.test(t)) return { decision: { category: "Troll", language: lang, confidence: 0.6, action: "review", publicReply: "", sendDm: false, dmText: "" }, usage };
    if (RE.discount.test(t) || /2 ta nile|দুইটা নিলে/.test(t)) return { decision: { category: "Order intent", language: lang, confidence: 0.6, action: "review", publicReply: "", sendDm: false, dmText: "" }, usage };
    if (RE.price.test(t))
      return { decision: { category: "Price question", language: lang, confidence: 0.9, action: "reply", publicReply: say(lang, "ইনবক্স চেক করুন, দাম আর ডেলিভারি চার্জ পাঠিয়েছি।", "Inbox check korun, dam ar delivery charge pathiyechi.", "Check your inbox, we sent the price and delivery charge."), sendDm: true, dmText: dmFor(ctx, lang) }, usage };
    if (RE.delivery.test(t))
      return { decision: { category: "Delivery", language: lang, confidence: 0.9, action: "reply", publicReply: say(lang, "জি, সারা বাংলাদেশে ডেলিভারি হয়। বিস্তারিত ইনবক্সে দিলাম।", "Ji, shara Bangladesh e delivery hoy. Details inbox e dilam.", "Yes, we deliver across Bangladesh. Details are in your inbox."), sendDm: true, dmText: dmFor(ctx, lang) }, usage };
    if (RE.stock.test(t))
      return { decision: { category: "Stock question", language: lang, confidence: 0.85, action: "reply", publicReply: say(lang, "জি আছে! বিস্তারিত ইনবক্সে দিলাম।", "Ji ache! Details inbox e dilam.", "Yes, it's available. Sent you the details by message."), sendDm: true, dmText: dmFor(ctx, lang) }, usage };
    return { decision: { category: "Other", language: lang, confidence: 0.5, action: "review", publicReply: "", sendDm: false, dmText: "" }, usage };
  },

  async caption(ctx) {
    const p = ctx.product;
    const price = p ? `৳${(p.pricePaisa / 100).toLocaleString("en-IN")}` : "";
    const what = p?.name ?? ctx.brief ?? "our new collection";
    const tags = `#${ctx.business.name.replace(/[^A-Za-z0-9]/g, "")} #OnlineShopBD #CashOnDelivery`;
    const sets: Record<string, string[]> = {
      bn: [
        `✨ নতুন এসেছে: ${what}${price ? `\n💰 দাম মাত্র ${price}` : ""}\n🚚 সারা দেশে ক্যাশ অন ডেলিভারি\n📩 অর্ডার করতে ইনবক্স করুন অথবা কমেন্টে "দাম" লিখুন।\n${tags}`,
        `${what} এখন স্টকে আছে!${price ? ` মাত্র ${price}।` : ""} সীমিত সংখ্যক, দেরি করবেন না 🔥\nঅর্ডার: ইনবক্স বা হোয়াটসঅ্যাপ।\n${tags}`,
        `${ctx.business.name} এর পক্ষ থেকে বিশেষ অফার 🎁 ${what}${price ? `, ${price}` : ""}। ঢাকায় ১-২ দিনে ডেলিভারি।`,
      ],
      "bn-Latn": [
        `✨ Notun eseche: ${what}${price ? `\n💰 Dam matro ${price}` : ""}\n🚚 Shara deshe cash on delivery\n📩 Order korte inbox korun ba comment e "price" likhun.\n${tags}`,
        `${what} ekhon stock e ache!${price ? ` Matro ${price}.` : ""} Limited stock, deri korben na 🔥\n${tags}`,
        `${ctx.business.name} er special offer 🎁 ${what}${price ? `, ${price}` : ""}. Dhakay 1-2 dine delivery.`,
      ],
      en: [
        `✨ Just in: ${what}${price ? `\n💰 Only ${price}` : ""}\n🚚 Cash on delivery all over Bangladesh\n📩 Message us or comment "price" to order.\n${tags}`,
        `${what} is back in stock!${price ? ` ${price}.` : ""} Limited pieces, grab yours today 🔥\n${tags}`,
        `A little treat from ${ctx.business.name} 🎁 ${what}${price ? ` for ${price}` : ""}. Delivered in 1 to 2 days in Dhaka.`,
      ],
    };
    let options = sets[ctx.language] ?? sets.en;
    if (ctx.tone === "short") options = options.map((o) => o.split("\n")[0]);
    return { options, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
  },

  async adapt(ctx) {
    // Without an AI key: the first lines and the last two hashtags, shortened to fit by the server.
    const lines = ctx.caption.split("\n").map((l) => l.trim()).filter(Boolean);
    const tags = (ctx.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).slice(-2).join(" ");
    const body = lines.filter((l) => !/^#/.test(l));
    const versions = Object.fromEntries(
      ctx.places.map((p) => {
        const keep = p.room < 600 ? body.slice(0, 2) : body;
        return [p.id, [...keep, p.platform === "Google Business" ? "" : tags].filter(Boolean).join("\n")];
      }),
    );
    return { versions, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
  },

  async insight(ctx) {
    const asks = ctx.transcript.filter((m) => m.from === "customer").length;
    const lang = detectLang(ctx.transcript.filter((m) => m.from === "customer").map((m) => m.text).join(" "));
    const langName = { bn: "Bangla", en: "English", "bn-Latn": "Banglish" }[lang];
    const text =
      ctx.contact.ordersCount > 0
        ? `${ctx.contact.name} has ordered ${ctx.contact.ordersCount} time(s) and writes in ${langName}. A follow-up with a matching accessory is a good next step.`
        : `${ctx.contact.name} sent ${asks} message(s) in ${langName} and has not ordered yet. A short reply with price, stock and delivery charge may close it.`;
    return { text, usage: { model: "mock", inputTokens: 0, outputTokens: 0 } };
  },
};
