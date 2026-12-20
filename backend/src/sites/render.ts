import { formatMoney } from "../lib/money.ts";
import { DEFAULT_THEME, type Block, type Theme } from "./blocks.ts";

export interface ProductLite {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  pricePaisa: number;
  stock: number;
  images: string[];
  variants: { id: string; name: string; pricePaisa: number | null; stock: number }[];
  /** Approved reviews, newest first, and their average. */
  reviews?: { name: string; rating: number; text: string | null; reply: string | null; verified: boolean; createdAt: Date }[];
  rating?: { average: number; count: number } | null;
}

export interface RenderCtx {
  siteName: string;
  slug: string;
  theme: Theme;
  currency: string;
  products: ProductLite[];
  nav: { title: string; path: string }[];
  /** "/s/<slug>" on our domain, "" on the shop's own domain. */
  basePath: string;
  mode: "live" | "preview";
  selectedId?: string | null;
  currentPath: string;
  /** Latest social posts with a picture, for the "Social posts" block. */
  posts?: { mediaUrl: string | null; caption: string | null; url: string | null }[];
  site?: SiteSettings;
  seo?: { title?: string | null; description?: string | null; image?: string | null; url?: string | null; type?: "website" | "product"; /** Structured data for search engines (schema.org). */ data?: object };
  /** Website chat widget key, when the site shows the live chat bubble. */
  widgetKey?: string | null;
  /** Checkout settings the cart needs: which payments, ask for email, paused. */
  checkout?: { cod: boolean; online: boolean; askEmail: boolean; paused: boolean; pausedMessage: string };
  reviewsEnabled?: boolean;
}

export interface SiteSettings {
  favicon?: string;
  whatsapp?: string;
  messenger?: string;
  chatButton?: boolean;
  chatWidget?: boolean;
  metaPixelId?: string;
  gaId?: string;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
/** Only web links, page paths, anchors, tel: and mailto:. Anything else (javascript:...) becomes "#". */
function safeLink(v: unknown, ctx: RenderCtx) {
  const s = str(v).trim();
  if (!s) return "";
  if (s.startsWith("#")) return s;
  if (s.startsWith("/")) return `${ctx.basePath}${s === "/" ? "" : s}` || "/";
  if (/^(https?:|mailto:|tel:)/i.test(s)) return s;
  return "#";
}
const safeImage = (v: unknown) => {
  const s = str(v).trim();
  return /^https?:\/\//i.test(s) || s.startsWith("/") ? s : "";
};
const lines = (v: unknown) =>
  str(v)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split("|").map((x) => x.trim()));
const paras = (v: unknown) =>
  str(v)
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");

const money = (p: number, ctx: RenderCtx) => esc(formatMoney(p, ctx.currency));
const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

const stars = (n: number) => `<span class="stars" aria-label="${n} out of 5">${"★".repeat(Math.round(n))}${"☆".repeat(5 - Math.round(n))}</span>`;

/** The inquiry form, used by the block and by the built-in /inquiry page. */
export function inquiryForm(p: Record<string, unknown>) {
  const who = str(p.audience) || "everyone";
  return `<section class="sec" id="inquiry"><div class="wrap narrow"><form class="oform" data-inquiry-form data-thanks="${esc(p.thanks || "Thanks! We will reply soon.")}">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${p.text ? `<p class="muted">${esc(p.text)}</p>` : ""}
    ${who === "everyone" ? `<div class="pay"><label><input type="radio" name="type" value="customer" checked> For myself</label><label><input type="radio" name="type" value="corporate"> For a company</label></div>` : `<input type="hidden" name="type" value="${who === "companies" ? "corporate" : "customer"}">`}
    <div class="two"><div class="field"><label>Your name</label><input name="name" required maxlength="100" autocomplete="name"></div><div class="field" data-company ${who === "customers" ? "hidden" : ""}><label>Company${who === "companies" ? "" : " (optional)"}</label><input name="company" maxlength="120" autocomplete="organization" ${who === "companies" ? "required" : ""}></div></div>
    <div class="two"><div class="field"><label>Phone</label><input name="phone" required inputmode="tel" maxlength="20" autocomplete="tel"></div><div class="field"><label>Email (optional)</label><input name="email" type="email" maxlength="120" autocomplete="email"></div></div>
    <div class="field"><label>What do you need?</label><input name="products" maxlength="500" placeholder="Products, sizes, colours"></div>
    ${p.askQuantity || p.askBudget || p.askDate ? `<div class="three">${p.askQuantity ? `<div class="field"><label>How many</label><input name="quantity" type="number" min="1" inputmode="numeric"></div>` : ""}${p.askBudget ? `<div class="field"><label>Budget</label><input name="budget" type="number" min="0" inputmode="decimal"></div>` : ""}${p.askDate ? `<div class="field"><label>Needed by</label><input name="neededBy" type="date"></div>` : ""}</div>` : ""}
    <div class="field"><label>Details</label><textarea name="message" required rows="4" maxlength="3000" placeholder="Branding, delivery place, anything else"></textarea></div>
    <button class="btn btn--block" type="submit">${esc(p.buttonText || "Send inquiry")}</button></form></div></section>`;
}

function productCard(p: ProductLite, ctx: RenderCtx) {
  const img = safeImage(p.images[0]);
  const inStock = p.stock > 0 || p.variants.some((v) => v.stock > 0);
  const href = `${ctx.basePath}/p/${encodeURIComponent(p.sku)}`;
  return `<article class="card">
    <a class="card__img" href="${href}">${img ? `<img src="${esc(img)}" alt="${esc(p.name)}" loading="lazy">` : `<span class="ph">${esc(initials(p.name))}</span>`}</a>
    <div class="card__body"><a class="card__name" href="${href}">${esc(p.name)}</a>${p.rating ? `<div class="card__rate">${stars(p.rating.average)} <small>(${p.rating.count})</small></div>` : ""}<div class="card__price">${money(p.pricePaisa, ctx)}</div>
    ${inStock ? `<button class="btn btn--sm" type="button" data-add='${esc(JSON.stringify({ id: p.id, name: p.name, price: p.pricePaisa, variants: p.variants.filter((v) => v.stock > 0).map((v) => ({ id: v.id, name: v.name, price: v.pricePaisa ?? p.pricePaisa })) }))}'>Add to cart</button>` : `<span class="muted">Out of stock</span>`}</div>
  </article>`;
}

function pickProducts(props: Record<string, unknown>, ctx: RenderCtx) {
  const source = str(props.source);
  const limit = Math.max(1, Math.min(60, Number(props.limit) || 8));
  let list = ctx.products;
  if (source === "in stock") list = list.filter((p) => p.stock > 0 || p.variants.some((v) => v.stock > 0));
  if (source === "chosen SKUs") {
    const skus = str(props.skus).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    list = skus.map((s) => ctx.products.find((p) => p.sku.toLowerCase() === s)).filter((p): p is ProductLite => !!p);
  }
  return list.slice(0, limit);
}

function block(b: Block, ctx: RenderCtx): string {
  const p = b.props ?? {};
  switch (b.type) {
    case "announcement":
      return `<div class="announce">${esc(p.text)}</div>`;
    case "header": {
      const logo = safeImage(p.logoImage);
      return `<header class="hdr ${p.sticky ? "hdr--sticky" : ""}"><div class="wrap hdr__in">
        <a class="logo" href="${ctx.basePath || "/"}">${logo ? `<img src="${esc(logo)}" alt="${esc(p.logoText || ctx.siteName)}">` : esc(p.logoText || ctx.siteName)}</a>
        <nav class="menu">${ctx.nav.map((n) => `<a href="${safeLink(n.path, ctx)}" ${n.path === ctx.currentPath ? 'aria-current="page"' : ""}>${esc(n.title)}</a>`).join("")}</nav>
        ${p.showCart !== false ? `<button class="cartbtn" type="button" data-open-cart aria-label="Open cart">Cart <span data-cart-count>0</span></button>` : ""}
      </div></header>`;
    }
    case "hero": {
      const img = safeImage(p.image);
      const layout = str(p.layout) || "picture right";
      const text = `<div class="hero__text"><h1>${esc(p.heading)}</h1>${p.subheading ? `<p class="lead">${esc(p.subheading)}</p>` : ""}${p.buttonText ? `<a class="btn" href="${safeLink(p.buttonLink, ctx) || "#products"}">${esc(p.buttonText)}</a>` : ""}</div>`;
      if (layout === "picture behind") return `<section class="hero hero--behind" style="${img ? `background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.45)),url('${esc(img)}')` : ""}"><div class="wrap align-${esc(p.align || "center")}">${text}</div></section>`;
      if (layout === "text only" || !img) return `<section class="hero"><div class="wrap align-${esc(p.align || "left")}">${text}</div></section>`;
      return `<section class="hero"><div class="wrap hero__grid align-${esc(p.align || "left")}">${text}<img class="hero__img" src="${esc(img)}" alt=""></div></section>`;
    }
    case "products": {
      const list = pickProducts(p, ctx);
      return `<section class="sec" id="products"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}
        ${list.length ? `<div class="grid cols-${esc(p.columns || "4")}">${list.map((x) => productCard(x, ctx)).join("")}</div>` : `<p class="muted">Products you add in Inventory appear here.</p>`}</div></section>`;
    }
    case "product-highlight": {
      const x = ctx.products.find((q) => q.sku.toLowerCase() === str(p.sku).trim().toLowerCase()) ?? ctx.products[0];
      if (!x) return `<section class="sec"><div class="wrap"><p class="muted">Pick a product SKU for this block.</p></div></section>`;
      const img = safeImage(x.images[0]);
      return `<section class="sec"><div class="wrap split">${img ? `<img class="split__img" src="${esc(img)}" alt="">` : `<div class="split__img ph ph--big">${esc(initials(x.name))}</div>`}
        <div>${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}<h2>${esc(x.name)}</h2><p class="price">${money(x.pricePaisa, ctx)}</p>${x.description ? paras(x.description) : ""}
        <button class="btn" type="button" data-add='${esc(JSON.stringify({ id: x.id, name: x.name, price: x.pricePaisa, variants: x.variants.filter((v) => v.stock > 0).map((v) => ({ id: v.id, name: v.name, price: v.pricePaisa ?? x.pricePaisa })) }))}'>Add to cart</button></div></div></section>`;
    }
    case "text":
      return `<section class="sec"><div class="wrap narrow align-${esc(p.align || "left")}">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${paras(p.body)}</div></section>`;
    case "image-text": {
      const img = safeImage(p.image);
      return `<section class="sec"><div class="wrap split ${p.imageSide === "right" ? "split--rev" : ""}">${img ? `<img class="split__img" src="${esc(img)}" alt="">` : `<div class="split__img ph ph--big">${esc(initials(str(p.heading) || "Img"))}</div>`}
        <div>${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${paras(p.body)}${p.buttonText ? `<a class="btn" href="${safeLink(p.buttonLink, ctx) || "#"}">${esc(p.buttonText)}</a>` : ""}</div></div></section>`;
    }
    case "features":
      return `<section class="sec sec--tint"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}<div class="feats">${lines(p.items).map(([t, d]) => `<div class="feat"><h3>${esc(t)}</h3>${d ? `<p>${esc(d)}</p>` : ""}</div>`).join("")}</div></div></section>`;
    case "testimonials":
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}<div class="quotes">${lines(p.items).map(([q, n]) => `<figure class="quote"><blockquote>“${esc(q)}”</blockquote>${n ? `<figcaption>${esc(n)}</figcaption>` : ""}</figure>`).join("")}</div></div></section>`;
    case "faq":
      return `<section class="sec"><div class="wrap narrow">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${lines(p.items).map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div></section>`;
    case "gallery": {
      const imgs = lines(p.images).map(([u]) => safeImage(u)).filter(Boolean);
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${imgs.length ? `<div class="gallery">${imgs.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join("")}</div>` : `<p class="muted">Add picture links, one per line.</p>`}</div></section>`;
    }
    case "video": {
      const m = str(p.url).match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
      return `<section class="sec"><div class="wrap narrow">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${m ? `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${m[1]}" title="${esc(p.heading || "Video")}" allowfullscreen loading="lazy"></iframe></div>` : `<p class="muted">Paste a YouTube link.</p>`}</div></section>`;
    }
    case "cta":
      return `<section class="cta"><div class="wrap align-center"><h2>${esc(p.heading)}</h2>${p.text ? `<p>${esc(p.text)}</p>` : ""}${p.buttonText ? `<a class="btn btn--light" href="${safeLink(p.buttonLink, ctx) || "#"}">${esc(p.buttonText)}</a>` : ""}</div></section>`;
    case "contact": {
      const wa = str(p.whatsapp).replace(/\D/g, "");
      return `<section class="sec" id="contact"><div class="wrap narrow">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}<div class="contact">
        ${p.phone ? `<a class="btn" href="tel:${esc(str(p.phone).replace(/[^\d+]/g, ""))}">Call ${esc(p.phone)}</a>` : ""}
        ${wa ? `<a class="btn btn--ghost" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
        ${p.email ? `<a class="btn btn--ghost" href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ""}</div>
        ${p.address ? `<p class="addr">${esc(p.address).replace(/\n/g, "<br>")}${p.mapLink ? ` <a href="${safeLink(p.mapLink, ctx)}" target="_blank" rel="noopener">Map</a>` : ""}</p>` : ""}</div></section>`;
    }
    case "spacer":
      return `<div class="space space--${esc(p.size || "medium")}"></div>`;
    case "footer":
      return `<footer class="ftr"><div class="wrap ftr__in"><div>${esc(p.text)}</div>
        ${p.showPages !== false ? `<nav>${ctx.nav.map((n) => `<a href="${safeLink(n.path, ctx)}">${esc(n.title)}</a>`).join("")}</nav>` : ""}
        <div>${p.facebook ? `<a href="${safeLink(p.facebook, ctx)}" target="_blank" rel="noopener">Facebook</a>` : ""}${p.instagram ? ` <a href="${safeLink(p.instagram, ctx)}" target="_blank" rel="noopener">Instagram</a>` : ""}</div></div></footer>`;
    case "slider": {
      const slides = lines(p.slides).map(([img, h, bt, bl]) => ({ img: safeImage(img), h, bt, bl })).filter((x) => x.img);
      if (!slides.length) return `<section class="sec"><div class="wrap"><p class="muted">Add slides: picture link | headline | button | link</p></div></section>`;
      return `<section class="slider slider--${esc(p.height || "medium")}" data-slider="${Math.max(2, Math.min(20, Number(p.seconds) || 5))}">
        ${slides.map((s, i) => `<div class="slide ${i ? "" : "is-on"}" style="background-image:linear-gradient(rgba(0,0,0,.15),rgba(0,0,0,.5)),url('${esc(s.img)}')"><div class="wrap">${s.h ? `<h2>${esc(s.h)}</h2>` : ""}${s.bt ? `<a class="btn" href="${safeLink(s.bl, ctx) || "#"}">${esc(s.bt)}</a>` : ""}</div></div>`).join("")}
        ${slides.length > 1 ? `<div class="dots">${slides.map((_, i) => `<button type="button" aria-label="Slide ${i + 1}" data-dot="${i}" ${i ? "" : 'class="is-on"'}></button>`).join("")}</div>` : ""}</section>`;
    }
    case "countdown": {
      const ends = str(p.endsAt).trim();
      const at = ends ? Date.parse(ends.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(ends) ? "" : "+06:00")) : NaN;
      return `<section class="sec countdown"><div class="wrap align-center">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}
        <div class="clock" data-countdown ${Number.isFinite(at) ? `data-ends="${at}"` : `data-hours="${Math.max(1, Math.min(720, Number(p.hours) || 24))}" data-key="${esc(b.id)}"`} data-ended="${esc(p.endedText || "")}">
        ${["Days", "Hours", "Minutes", "Seconds"].map((l) => `<div><b>00</b><span>${l}</span></div>`).join("")}</div>
        ${p.buttonText ? `<a class="btn" href="${safeLink(p.buttonLink, ctx) || "#order"}">${esc(p.buttonText)}</a>` : ""}</div></section>`;
    }
    case "order-form": {
      const x = ctx.products.find((q) => q.sku.toLowerCase() === str(p.sku).trim().toLowerCase()) ?? ctx.products[0];
      if (!x) return `<section class="sec"><div class="wrap"><p class="muted">Add a product in Inventory first.</p></div></section>`;
      const variants = x.variants.filter((v) => v.stock > 0);
      const img = safeImage(x.images[0]);
      return `<section class="sec" id="order"><div class="wrap narrow"><form class="oform" data-order-form data-product="${esc(x.id)}" data-price="${x.pricePaisa}">
        ${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${p.note ? `<p class="muted">${esc(p.note)}</p>` : ""}
        <div class="oform__item">${img ? `<img src="${esc(img)}" alt="">` : `<span class="ph">${esc(initials(x.name))}</span>`}<div><strong>${esc(x.name)}</strong><div class="price" data-unit>${money(x.pricePaisa, ctx)}</div></div>
          <div class="qty"><button type="button" data-oq="-1" aria-label="One less">−</button><output name="qty">1</output><button type="button" data-oq="1" aria-label="One more">+</button></div></div>
        ${variants.length ? `<div class="field"><label>Choose</label><select name="variant">${variants.map((v) => `<option value="${esc(v.id)}" data-price="${v.pricePaisa ?? x.pricePaisa}">${esc(v.name)}${v.pricePaisa ? `, ${money(v.pricePaisa, ctx)}` : ""}</option>`).join("")}</select></div>` : ""}
        <div class="two"><div class="field"><label>Your name</label><input name="name" required maxlength="80" autocomplete="name"></div><div class="field"><label>Phone</label><input name="phone" required inputmode="tel" maxlength="20" autocomplete="tel"></div></div>
        <div class="field"><label>Full address</label><textarea name="address" required rows="2" maxlength="300" autocomplete="street-address"></textarea></div>
        ${p.online ? `<div class="pay"><label><input type="radio" name="payment" value="COD" checked> Cash on delivery</label><label><input type="radio" name="payment" value="ONLINE"> Pay online</label></div>` : `<input type="hidden" name="payment" value="COD">`}
        <p class="oform__total"><span>Total (delivery added on confirmation)</span><strong data-total>${money(x.pricePaisa, ctx)}</strong></p>
        <button class="btn btn--block" type="submit">${esc(p.buttonText || "Confirm order")}</button></form></div></section>`;
    }
    case "lead-form":
      return `<section class="sec"><div class="wrap narrow"><form class="oform" data-lead-form data-thanks="${esc(p.thanks || "Thanks!")}">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${p.text ? `<p class="muted">${esc(p.text)}</p>` : ""}
        <div class="two"><div class="field"><label>Your name</label><input name="name" required maxlength="80" autocomplete="name"></div><div class="field"><label>Phone</label><input name="phone" required inputmode="tel" maxlength="20" autocomplete="tel"></div></div>
        ${p.askMessage ? `<div class="field"><label>Message (optional)</label><textarea name="message" rows="3" maxlength="500"></textarea></div>` : ""}
        <button class="btn btn--block" type="submit">${esc(p.buttonText || "Send")}</button></form></div></section>`;
    case "inquiry-form":
      return inquiryForm(p);
    case "stats":
      return `<section class="sec"><div class="wrap"><div class="stats">${lines(p.items).map(([n, l]) => `<div><b>${esc(n)}</b>${l ? `<span>${esc(l)}</span>` : ""}</div>`).join("")}</div></div></section>`;
    case "steps":
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2 class="align-center">${esc(p.heading)}</h2>` : ""}<ol class="steps">${lines(p.items).map(([t, d], i) => `<li><span>${i + 1}</span><h3>${esc(t)}</h3>${d ? `<p>${esc(d)}</p>` : ""}</li>`).join("")}</ol></div></section>`;
    case "pricing":
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2 class="align-center">${esc(p.heading)}</h2>` : ""}<div class="plans">${lines(p.items)
        .map(([name, price, incl, link, best]) => `<div class="plan ${/best/i.test(best ?? "") ? "plan--best" : ""}">${/best/i.test(best ?? "") ? `<span class="badge">Most popular</span>` : ""}<h3>${esc(name)}</h3><div class="price">${esc(price)}</div><ul>${str(incl).split(",").map((x) => x.trim()).filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join("")}</ul><a class="btn btn--block" href="${safeLink(link, ctx) || "#order"}">${esc(p.buttonText || "Order")}</a></div>`)
        .join("")}</div></div></section>`;
    case "logos":
      return `<section class="sec sec--slim"><div class="wrap align-center">${p.heading ? `<h3 class="muted">${esc(p.heading)}</h3>` : ""}<div class="logos">${lines(p.items).map(([x]) => (safeImage(x) ? `<img src="${esc(safeImage(x))}" alt="" loading="lazy">` : `<span>${esc(x)}</span>`)).join("")}</div></div></section>`;
    case "posts-feed": {
      const list = (ctx.posts ?? []).filter((x) => safeImage(x.mediaUrl)).slice(0, Math.max(1, Math.min(12, Number(p.limit) || 6)));
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${list.length ? `<div class="feed">${list.map((x) => `<a href="${x.url ? esc(safeLink(x.url, ctx)) : "#"}" target="_blank" rel="noopener"><img src="${esc(safeImage(x.mediaUrl))}" alt="${esc(str(x.caption).slice(0, 80))}" loading="lazy"></a>`).join("")}</div>` : `<p class="muted">Posts with pictures from your Posts planner show up here.</p>`}
        ${p.pageLink ? `<p class="align-center"><a class="btn btn--ghost" href="${safeLink(p.pageLink, ctx)}" target="_blank" rel="noopener">Follow us</a></p>` : ""}</div></section>`;
    }
    case "map": {
      const q = str(p.address).trim();
      return `<section class="sec"><div class="wrap">${p.heading ? `<h2>${esc(p.heading)}</h2>` : ""}${q ? `<iframe class="map map--${esc(p.height || "medium")}" src="https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed" title="Map" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>` : `<p class="muted">Type the address to show.</p>`}</div></section>`;
    }
    default:
      return "";
  }
}

const FONTS: Record<Theme["font"], { stack: string; href?: string }> = {
  system: { stack: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' },
  serif: { stack: '"Fraunces",Georgia,serif', href: "https://fonts.googleapis.com/css2?family=Fraunces:wght@400;600&display=swap" },
  rounded: { stack: '"Nunito",system-ui,sans-serif', href: "https://fonts.googleapis.com/css2?family=Nunito:wght@400;700&display=swap" },
  bangla: { stack: '"Hind Siliguri",system-ui,sans-serif', href: "https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600&display=swap" },
};
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : d);

function css(t: Theme) {
  const font = FONTS[t.font] ?? FONTS.system;
  const r = Math.max(0, Math.min(28, Number(t.radius) || 0));
  return `:root{--p:${hex(t.primary, DEFAULT_THEME.primary)};--bg:${hex(t.background, DEFAULT_THEME.background)};--tx:${hex(t.text, DEFAULT_THEME.text)};--r:${r}px;--f:${font.stack}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--tx);font:16px/1.6 var(--f),"Hind Siliguri",sans-serif}
img{max-width:100%;display:block}a{color:inherit}h1,h2,h3{line-height:1.2;margin:0 0 .5em}h1{font-size:clamp(2rem,5vw,3.2rem)}h2{font-size:clamp(1.4rem,3vw,2rem)}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}.narrow{max-width:760px}.align-center{text-align:center}.align-center .contact{justify-content:center}.muted{opacity:.65}
.btn{display:inline-block;background:var(--p);color:#fff;border:0;border-radius:var(--r);padding:12px 22px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.btn:hover{filter:brightness(1.08)}.btn--sm{padding:8px 14px;font-size:.92rem}.btn--ghost{background:transparent;color:var(--p);box-shadow:inset 0 0 0 2px var(--p)}.btn--light{background:#fff;color:var(--p)}
.announce{background:var(--tx);color:var(--bg);text-align:center;font-size:.88rem;padding:7px 12px}
.hdr{background:var(--bg);border-bottom:1px solid color-mix(in srgb,var(--tx) 12%,transparent);z-index:20}.hdr--sticky{position:sticky;top:0}
.hdr__in{display:flex;align-items:center;gap:20px;min-height:64px}.logo{font-weight:700;font-size:1.25rem;text-decoration:none}.logo img{max-height:40px}
.menu{display:flex;gap:18px;flex:1;overflow-x:auto}.menu a{text-decoration:none;opacity:.8;white-space:nowrap}.menu a[aria-current]{opacity:1;font-weight:600;box-shadow:0 2px 0 var(--p)}
.cartbtn{border:1px solid color-mix(in srgb,var(--tx) 20%,transparent);background:transparent;border-radius:999px;padding:7px 14px;font:inherit;cursor:pointer;color:inherit}.cartbtn span{background:var(--p);color:#fff;border-radius:999px;padding:0 7px;margin-left:4px;font-size:.85rem}
.hero{padding:clamp(48px,9vw,110px) 0}.hero__grid{display:grid;grid-template-columns:1.1fr 1fr;gap:40px;align-items:center}.hero__img{border-radius:var(--r);width:100%;aspect-ratio:4/3;object-fit:cover}
.lead{font-size:1.15rem;opacity:.8;max-width:38em}.align-center .lead{margin-inline:auto}.hero--behind{background-size:cover;background-position:center;color:#fff;padding:clamp(80px,14vw,170px) 0}
.sec{padding:clamp(36px,6vw,72px) 0}.sec--tint{background:color-mix(in srgb,var(--p) 7%,var(--bg))}
.grid{display:grid;gap:20px}.cols-2{grid-template-columns:repeat(2,1fr)}.cols-3{grid-template-columns:repeat(3,1fr)}.cols-4{grid-template-columns:repeat(4,1fr)}
.card{background:#fff;border-radius:var(--r);overflow:hidden;box-shadow:0 1px 0 color-mix(in srgb,var(--tx) 10%,transparent),0 6px 20px -12px rgba(0,0,0,.25);display:flex;flex-direction:column}
.card__img{aspect-ratio:1;background:color-mix(in srgb,var(--p) 10%,#fff);display:grid;place-items:center}.card__img img{width:100%;height:100%;object-fit:cover}
.ph{font-size:2rem;font-weight:700;color:var(--p);opacity:.7}.ph--big{display:grid;place-items:center;font-size:4rem;aspect-ratio:1;background:color-mix(in srgb,var(--p) 10%,#fff);border-radius:var(--r)}
.card__body{padding:14px;display:grid;gap:6px;color:#222}.card__name{text-decoration:none;font-weight:600}.card__price,.price{font-weight:700;color:var(--p)}.price{font-size:1.5rem}
.split{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:center}.split--rev>:first-child{order:2}.split__img{border-radius:var(--r);width:100%;aspect-ratio:4/3;object-fit:cover}
.badge{display:inline-block;background:var(--p);color:#fff;border-radius:999px;padding:2px 12px;font-size:.8rem;margin-bottom:10px}
.feats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:24px}.feat h3{font-size:1.05rem;color:var(--p)}.feat p{margin:0;opacity:.8}
.quotes{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}.quote{margin:0;background:#fff;color:#222;border-radius:var(--r);padding:22px}.quote blockquote{margin:0 0 10px;font-size:1.05rem}.quote figcaption{opacity:.65;font-size:.9rem}
.faq{border-bottom:1px solid color-mix(in srgb,var(--tx) 15%,transparent);padding:14px 0}.faq summary{cursor:pointer;font-weight:600}.faq p{margin:.6em 0 0;opacity:.85}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}.gallery img{border-radius:var(--r);aspect-ratio:1;object-fit:cover;width:100%}
.video{position:relative;aspect-ratio:16/9}.video iframe{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:var(--r)}
.cta{background:var(--p);color:#fff;padding:56px 0}.contact{display:flex;gap:12px;flex-wrap:wrap}.addr{margin-top:16px;opacity:.85}
.space--small{height:24px}.space--medium{height:56px}.space--large{height:110px}
.ftr{border-top:1px solid color-mix(in srgb,var(--tx) 12%,transparent);padding:28px 0;font-size:.92rem}.ftr__in{display:flex;gap:20px;flex-wrap:wrap;justify-content:space-between}.ftr nav{display:flex;gap:14px;flex-wrap:wrap}.ftr a{opacity:.8}
.pdp{display:grid;grid-template-columns:1fr 1fr;gap:40px;padding:48px 0}.pdp__thumbs{display:flex;gap:8px;margin-top:8px}.pdp__thumbs img{width:64px;height:64px;object-fit:cover;border-radius:6px;cursor:pointer}
.pdp select{font:inherit;padding:8px;border-radius:8px;margin:10px 0;min-width:200px}
.drawer{position:fixed;inset:0 0 0 auto;width:min(420px,100vw);background:#fff;color:#222;box-shadow:-10px 0 40px rgba(0,0,0,.2);transform:translateX(105%);transition:transform .25s;z-index:50;display:flex;flex-direction:column}
.drawer[data-open]{transform:none}.drawer__head{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid #eee}.drawer__body{padding:16px 20px;overflow:auto;flex:1}
.line{display:grid;grid-template-columns:1fr auto;gap:4px 10px;padding:10px 0;border-bottom:1px solid #f0f0f0}.qty{display:flex;gap:6px;align-items:center}.qty button{width:28px;height:28px;border-radius:6px;border:1px solid #ddd;background:#fff;cursor:pointer}
.field{display:grid;gap:4px;margin:10px 0}.field input,.field textarea{font:inherit;padding:10px;border:1px solid #ddd;border-radius:8px}.pay{display:flex;gap:14px;margin:8px 0}
.x{border:0;background:none;font-size:1.6rem;cursor:pointer;line-height:1}.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#222;color:#fff;padding:10px 18px;border-radius:999px;z-index:60}
.bg-light{background:color-mix(in srgb,var(--tx) 4%,var(--bg))}.bg-tint{background:color-mix(in srgb,var(--p) 9%,var(--bg))}.bg-dark{background:var(--tx);color:var(--bg)}.bg-brand{background:var(--p);color:#fff}
.bg-brand .btn{background:#fff;color:var(--p)}.bg-dark .card,.bg-brand .card,.bg-dark .quote,.bg-brand .quote,.bg-dark .plan,.bg-brand .plan,.bg-dark .oform,.bg-brand .oform{color:#222}.bg-brand .feat h3{color:#fff}
.sp-compact .sec,.sp-compact .hero{padding:18px 0}.sp-roomy .sec{padding:110px 0}.sec--slim{padding:28px 0}
.slider{position:relative;overflow:hidden;color:#fff}.slider--short{height:300px}.slider--medium{height:440px}.slider--tall{height:600px}
.slide{position:absolute;inset:0;background-size:cover;background-position:center;display:flex;align-items:flex-end;padding-bottom:56px;opacity:0;transition:opacity .8s}.slide.is-on{opacity:1;z-index:1}
.dots{position:absolute;bottom:18px;left:0;right:0;display:flex;gap:8px;justify-content:center;z-index:2}.dots button{width:10px;height:10px;border-radius:50%;border:0;background:rgba(255,255,255,.5);cursor:pointer;padding:0}.dots .is-on{background:#fff;width:26px;border-radius:6px}
.clock{display:flex;gap:12px;justify-content:center;margin:18px 0 26px}.clock div{background:var(--tx);color:var(--bg);border-radius:var(--r);min-width:84px;padding:14px 8px;display:grid}.clock b{font-size:2.2rem;line-height:1;font-variant-numeric:tabular-nums}.clock span{font-size:.75rem;opacity:.75;margin-top:6px;text-transform:uppercase;letter-spacing:.06em}
.oform{background:#fff;color:#222;border-radius:var(--r);padding:clamp(18px,4vw,32px);box-shadow:0 10px 40px -20px rgba(0,0,0,.35)}.oform h2{margin-top:0}.oform select{font:inherit;padding:10px;border:1px solid #ddd;border-radius:8px}
.oform__item{display:grid;grid-template-columns:64px 1fr auto;gap:14px;align-items:center;padding:12px;border:1px solid #eee;border-radius:var(--r);margin:14px 0}.oform__item img,.oform__item .ph{width:64px;height:64px;object-fit:cover;border-radius:8px;display:grid;place-items:center;font-size:1.2rem}.oform__item .price{font-size:1.1rem}
.oform__total{display:flex;justify-content:space-between;align-items:baseline;border-top:1px dashed #ddd;padding-top:12px}.oform__total strong{font-size:1.4rem;color:var(--p)}.oform .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.btn--block{display:block;width:100%;text-align:center;font-size:1.05rem;padding:14px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:20px;text-align:center}.stats b{display:block;font-size:clamp(2rem,5vw,2.8rem);color:var(--p);line-height:1.1}.stats span{opacity:.75}
.steps{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:22px;counter-reset:s}.steps li{text-align:center}.steps li>span{display:inline-grid;place-items:center;width:46px;height:46px;border-radius:50%;background:var(--p);color:#fff;font-weight:700;font-size:1.2rem;margin-bottom:10px}.steps p{opacity:.8;margin:0}
.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:20px;align-items:stretch}.plan{position:relative;background:#fff;color:#222;border-radius:var(--r);padding:26px;display:flex;flex-direction:column;gap:8px;box-shadow:0 1px 0 rgba(0,0,0,.06),0 10px 30px -18px rgba(0,0,0,.3)}.plan ul{padding-left:18px;margin:6px 0 16px;flex:1}.plan--best{outline:3px solid var(--p)}.plan .badge{position:absolute;top:-12px;left:22px}
.logos{display:flex;flex-wrap:wrap;gap:28px;justify-content:center;align-items:center;margin-top:10px}.logos img{max-height:40px;filter:grayscale(1);opacity:.75}.logos span{font-weight:700;font-size:1.15rem;opacity:.55}
.feed{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}.feed img{aspect-ratio:1;object-fit:cover;width:100%;border-radius:calc(var(--r)/2);transition:transform .2s}.feed a:hover img{transform:scale(1.03)}
.map{width:100%;border:0;border-radius:var(--r)}.map--short{height:240px}.map--medium{height:360px}.map--tall{height:520px}
.fab{position:fixed;right:18px;bottom:18px;display:grid;gap:10px;z-index:40}.fab a{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.25);font-weight:700;text-decoration:none;font-size:.8rem}.fab .wa{background:#25d366}.fab .ms{background:#0084ff}
.three{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.stars{color:#f5a623;letter-spacing:1px}.card__rate{font-size:.9rem}
.reviews{padding:24px 0 48px;border-top:1px solid color-mix(in srgb,var(--tx) 12%,transparent)}.review{padding:14px 0;border-bottom:1px solid color-mix(in srgb,var(--tx) 8%,transparent)}.review p{margin:.3em 0}.review .reply{margin-left:16px;padding-left:12px;border-left:3px solid var(--p);opacity:.85}
.rate-pick{display:flex;flex-direction:row-reverse;justify-content:flex-end;gap:4px}.rate-pick input{position:absolute;opacity:0;width:1px}.rate-pick label{font-size:1.6rem;color:#ccc;cursor:pointer}.rate-pick input:checked~label,.rate-pick label:hover,.rate-pick label:hover~label{color:#f5a623}
.paused{background:#fff3cd;color:#664d03;padding:12px;border-radius:8px;margin:10px 0}.field select{font:inherit;padding:10px;border:1px solid #ddd;border-radius:8px}
@media (max-width:800px){.three{grid-template-columns:1fr}}
@media (max-width:800px){.hide-mobile{display:none}.oform .two{grid-template-columns:1fr}.clock div{min-width:64px}.clock b{font-size:1.6rem}}@media (min-width:801px){.hide-desktop{display:none}}
@media (max-width:800px){.hero__grid,.split,.pdp{grid-template-columns:1fr}.cols-3,.cols-4{grid-template-columns:repeat(2,1fr)}.menu{display:none}}
${""}`;
}

function cartScript(ctx: RenderCtx) {
  const co = ctx.checkout ?? { cod: true, online: true, askEmail: false, paused: false, pausedMessage: "" };
  // Plain browser script: cart in localStorage, checkout posts to the storefront API.
  return `<script>(()=>{const SLUG=${JSON.stringify(ctx.slug)},CUR=${JSON.stringify(ctx.currency)},PREVIEW=${ctx.mode === "preview"},CO=${JSON.stringify(co).replace(/</g, "\\u003c")};
const LS=PREVIEW?{getItem:()=>null,setItem(){}}:localStorage,KEY="cart:"+SLUG,$=s=>document.querySelector(s),fmt=m=>{try{return new Intl.NumberFormat(CUR==="BDT"?"en-IN":"en-US",{style:"currency",currency:CUR,maximumFractionDigits:2}).format(m/100)}catch(e){return CUR+" "+(m/100)}};
let cart=[];try{cart=JSON.parse(LS.getItem(KEY)||"[]")}catch(e){}
const rid=()=>Math.random().toString(36).slice(2)+Date.now().toString(36);
let TOKEN=LS.getItem("ct:"+SLUG);if(!TOKEN){TOKEN=rid();LS.setItem("ct:"+SLUG,TOKEN)}
const qs=new URLSearchParams(location.search),UK="utm:"+SLUG;
if(qs.get("utm_source")||qs.get("fbclid")||qs.get("ttclid")||qs.get("gclid")){LS.setItem(UK,JSON.stringify({source:qs.get("utm_source")||(qs.get("fbclid")?"facebook":qs.get("ttclid")?"tiktok":qs.get("gclid")?"google":""),campaign:qs.get("utm_campaign")||"",id:qs.get("utm_id")||qs.get("campaign_id")||"",at:Date.now()}))}
const utm=()=>{try{const u=JSON.parse(LS.getItem(UK)||"null");return u&&Date.now()-u.at<30*864e5?u:null}catch(e){return null}};
const api=(path,body)=>fetch("/api/v1/storefront/"+SLUG+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Something went wrong");return d});
let snapT;const snap=()=>{if(PREVIEW)return;clearTimeout(snapT);snapT=setTimeout(()=>{const f=document.getElementById("checkout");if(!f||!cart.length)return;const d=new FormData(f),ph=String(d.get("phone")||"").replace(/\\D/g,"");if(ph.length<7)return;
api("/cart",{token:TOKEN,name:d.get("name")||undefined,phone:d.get("phone"),email:d.get("email")||undefined,address:d.get("address")||undefined,items:cart.map(l=>({productId:l.productId,variantId:l.variantId||undefined,quantity:l.qty}))}).catch(()=>{})},800)};
const save=()=>{LS.setItem(KEY,JSON.stringify(cart));draw()};
const toast=t=>{const d=document.createElement("div");d.className="toast";d.textContent=t;document.body.append(d);setTimeout(()=>d.remove(),2600)};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
document.body.insertAdjacentHTML("beforeend",'<aside class="drawer" id="drawer" aria-label="Cart"><div class="drawer__head"><strong>Your cart</strong><button class="x" type="button" data-close aria-label="Close">×</button></div><div class="drawer__body" id="cartbody"></div></aside>');
function draw(){document.querySelectorAll("[data-cart-count]").forEach(e=>e.textContent=cart.reduce((n,l)=>n+l.qty,0));const b=$("#cartbody");if(!b)return;
if(!cart.length){b.innerHTML='<p>Your cart is empty.</p>';return}
const sub=cart.reduce((n,l)=>n+l.qty*l.price,0);
b.innerHTML=cart.map((l,i)=>'<div class="line"><div><strong>'+esc(l.name)+'</strong><br><small>'+fmt(l.price)+'</small></div><div class="qty"><button type="button" data-q="'+i+'" data-d="-1">−</button>'+l.qty+'<button type="button" data-q="'+i+'" data-d="1">+</button></div></div>').join("")+
'<p style="display:flex;justify-content:space-between;margin:14px 0"><span>Items</span><strong>'+fmt(sub)+'</strong></p><p class="muted" style="font-size:.9rem">Delivery charge is added when you order.</p>'+
'<form id="checkout"><div class="field"><label>Your name</label><input name="name" required maxlength="80"></div><div class="field"><label>Phone</label><input name="phone" required inputmode="tel" maxlength="20"></div>'+
'<div class="field"><label>Full address</label><textarea name="address" required rows="2" maxlength="300"></textarea></div><div class="field"><label>Note (optional)</label><input name="note" maxlength="300"></div>'+
(CO.askEmail?'<div class="field"><label>Email</label><input name="email" type="email" maxlength="120"></div>':'')+
'<div class="pay">'+(CO.cod?'<label><input type="radio" name="payment" value="COD" checked> Cash on delivery</label>':'')+(CO.online?'<label><input type="radio" name="payment" value="ONLINE"'+(CO.cod?'':' checked')+'> Pay online</label>':'')+'</div>'+
(CO.paused?'<p class="paused">'+esc(CO.pausedMessage)+'</p>':'<button class="btn" style="width:100%" type="submit">Place order</button>')+'</form>';}
document.addEventListener("input",e=>{if(e.target.closest("#checkout"))snap()});
document.addEventListener("click",e=>{const add=e.target.closest("[data-add]");
if(add){const p=JSON.parse(add.dataset.add);let v=null;const sel=document.querySelector('select[data-variant="'+p.id+'"]');
if(sel&&sel.value)v=p.variants.find(x=>x.id===sel.value);else if(p.variants.length)v=p.variants[0];
const key=p.id+(v?":"+v.id:"");const ex=cart.find(l=>l.key===key);if(ex)ex.qty++;else cart.push({key,productId:p.id,variantId:v?v.id:null,name:p.name+(v?" ("+v.name+")":""),price:v?v.price:p.price,qty:1});
save();toast(p.name+" added to cart");return}
if(e.target.closest("[data-open-cart]")){$("#drawer").setAttribute("data-open","");return}
if(e.target.closest("[data-close]")){$("#drawer").removeAttribute("data-open");return}
const q=e.target.closest("[data-q]");if(q){const l=cart[+q.dataset.q];l.qty+= +q.dataset.d;if(l.qty<1)cart.splice(+q.dataset.q,1);save()}});
document.addEventListener("submit",async e=>{if(e.target.id!=="checkout")return;e.preventDefault();
if(PREVIEW){toast("Preview: checkout works on the published site");return}
const f=new FormData(e.target),btn=e.target.querySelector("button[type=submit]");btn.disabled=true;btn.textContent="Placing order...";
try{const r=await fetch("/api/v1/storefront/"+SLUG+"/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items:cart.map(l=>({productId:l.productId,variantId:l.variantId||undefined,quantity:l.qty})),name:f.get("name"),phone:f.get("phone"),address:f.get("address"),email:f.get("email")||undefined,note:f.get("note")||undefined,payment:f.get("payment")||"COD",cartToken:TOKEN,utm:utm()||undefined})});
const d=await r.json();if(!r.ok)throw new Error(d.message||"Could not place the order");cart=[];save();TOKEN=rid();LS.setItem("ct:"+SLUG,TOKEN);
if(d.payUrl){location.href=d.payUrl;return}
$("#cartbody").innerHTML='<h3>Thank you!</h3><p>Order <strong>#'+d.number+'</strong> is placed. Total '+fmt(d.totalPaisa)+'. We will call you to confirm.</p>';}
catch(err){toast(err.message);btn.disabled=false;btn.textContent="Place order"}});
document.querySelectorAll("[data-slider]").forEach(sl=>{const ss=[...sl.querySelectorAll(".slide")],ds=[...sl.querySelectorAll("[data-dot]")];if(ss.length<2)return;let i=0;
const go=n=>{ss[i].classList.remove("is-on");ds[i]&&ds[i].classList.remove("is-on");i=(n+ss.length)%ss.length;ss[i].classList.add("is-on");ds[i]&&ds[i].classList.add("is-on")};
let t=setInterval(()=>go(i+1),(+sl.dataset.slider||5)*1000);ds.forEach(d=>d.addEventListener("click",()=>{clearInterval(t);go(+d.dataset.dot);t=setInterval(()=>go(i+1),(+sl.dataset.slider||5)*1000)}))});
document.querySelectorAll("[data-countdown]").forEach(c=>{let end=+c.dataset.ends;if(!end){const k="cd:"+SLUG+":"+c.dataset.key;let f=+LS.getItem(k);if(!f){f=Date.now();LS.setItem(k,f)}end=f+(+c.dataset.hours)*3600000}
const b=c.querySelectorAll("b"),pad=n=>String(n).padStart(2,"0");const tick=()=>{let s=Math.max(0,Math.floor((end-Date.now())/1000));
if(!s&&c.dataset.ended){c.innerHTML="<p>"+esc(c.dataset.ended)+"</p>";clearInterval(iv);return}
b[0].textContent=pad(Math.floor(s/86400));b[1].textContent=pad(Math.floor(s%86400/3600));b[2].textContent=pad(Math.floor(s%3600/60));b[3].textContent=pad(s%60)};const iv=setInterval(tick,1000);tick()});
document.querySelectorAll("[data-order-form]").forEach(f=>{const unit=()=>{const o=f.querySelector("select[name=variant]");return o?+o.selectedOptions[0].dataset.price:+f.dataset.price},q=f.querySelector("output[name=qty]");
const upd=()=>{f.querySelector("[data-unit]").textContent=fmt(unit());f.querySelector("[data-total]").textContent=fmt(unit()*(+q.value))};
f.addEventListener("click",e=>{const b=e.target.closest("[data-oq]");if(!b)return;q.value=Math.max(1,Math.min(20,+q.value+(+b.dataset.oq)));upd()});
const v=f.querySelector("select[name=variant]");v&&v.addEventListener("change",upd);upd()});
document.addEventListener("submit",async e=>{const f=e.target;if(!f.matches("[data-order-form],[data-lead-form]"))return;e.preventDefault();
if(PREVIEW){toast("Preview: forms work on the published site");return}
const d=new FormData(f),btn=f.querySelector("button[type=submit]"),label=btn.textContent;btn.disabled=true;btn.textContent="Sending...";
try{let r,body;if(f.matches("[data-order-form]")){body={items:[{productId:f.dataset.product,variantId:d.get("variant")||undefined,quantity:+f.querySelector("output[name=qty]").value}],name:d.get("name"),phone:d.get("phone"),address:d.get("address"),payment:d.get("payment")||"COD",utm:utm()||undefined};
r=await fetch("/api/v1/storefront/"+SLUG+"/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})}
else{r=await fetch("/api/v1/storefront/"+SLUG+"/lead",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:d.get("name"),phone:d.get("phone"),message:d.get("message")||undefined,page:location.pathname})})}
const out=await r.json();if(!r.ok)throw new Error(out.message||"Could not send");
if(out.payUrl){location.href=out.payUrl;return}
try{window.fbq&&fbq("track",f.matches("[data-order-form]")?"Purchase":"Lead",out.totalPaisa?{value:out.totalPaisa/100,currency:CUR}:{})}catch(x){}
f.innerHTML=f.matches("[data-order-form]")?'<h2>Thank you!</h2><p>Order <strong>#'+out.number+'</strong> is placed. Total '+fmt(out.totalPaisa)+'. We will call you to confirm.</p>':'<h2>'+esc(f.dataset.thanks||"Thanks!")+'</h2>'}
catch(err){toast(err.message);btn.disabled=false;btn.textContent=label}});
document.addEventListener("change",e=>{const t=e.target;if(t.name==="type"&&t.closest("[data-inquiry-form]")){const c=t.closest("form").querySelector("[data-company] input");c&&(c.required=t.value==="corporate")}});
document.addEventListener("submit",async e=>{const f=e.target;if(!f.matches("[data-inquiry-form],[data-review-form]"))return;e.preventDefault();
if(PREVIEW){toast("Preview: forms work on the published site");return}
const d=new FormData(f),btn=f.querySelector("button[type=submit]"),label=btn.textContent;btn.disabled=true;btn.textContent="Sending...";
try{if(f.matches("[data-inquiry-form]")){await api("/inquiry",{type:d.get("type")||"customer",name:d.get("name"),company:d.get("company")||undefined,phone:d.get("phone"),email:d.get("email")||undefined,products:d.get("products")||undefined,quantity:d.get("quantity")?+d.get("quantity"):undefined,budget:d.get("budget")?+d.get("budget"):undefined,neededBy:d.get("neededBy")||undefined,message:d.get("message"),page:location.pathname});
try{window.fbq&&fbq("track","Lead")}catch(x){}f.innerHTML='<h2>'+esc(f.dataset.thanks||"Thanks!")+'</h2>'}
else{const out=await api("/review",{productId:f.dataset.product,name:d.get("name"),phone:d.get("phone")||undefined,rating:+d.get("rating"),text:d.get("text")||undefined});f.innerHTML='<h3>Thank you!</h3><p>'+(out.status==="APPROVED"?"Your review is up.":"Your review will show once the shop checks it.")+'</p>'}}
catch(err){toast(err.message);btn.disabled=false;btn.textContent=label}});
const rc=qs.get("cart");if(rc&&!PREVIEW){fetch("/api/v1/storefront/"+SLUG+"/cart/"+encodeURIComponent(rc)).then(r=>r.ok?r.json():null).then(d=>{if(!d||!d.items||!d.items.length)return;cart=d.items.map(l=>({key:l.productId+(l.variantId?":"+l.variantId:""),productId:l.productId,variantId:l.variantId,name:l.name,price:l.unitPricePaisa,qty:l.quantity}));TOKEN=rc;LS.setItem("ct:"+SLUG,TOKEN);save();
$("#drawer").setAttribute("data-open","");const f=document.getElementById("checkout");if(f){d.name&&(f.name.value=d.name);d.phone&&(f.phone.value=d.phone);d.address&&(f.address.value=d.address)}}).catch(()=>{})}
draw();
if(PREVIEW){document.addEventListener("click",e=>{const a=e.target.closest("a");if(a)e.preventDefault();const s=e.target.closest("[data-block-id]");if(s)parent.postMessage({type:"dk-select-block",id:s.dataset.blockId},"*")},true);
// The editor redraws this page on every change: tell it where we are, and go back there when it asks.
addEventListener("scroll",()=>parent.postMessage({type:"dk-scroll",y:scrollY},"*"),{passive:true});addEventListener("message",e=>{if(e.source!==parent||!e.data||e.data.type!=="dk-scroll")return;scrollTo(0,+e.data.y||0);const b=[...document.querySelectorAll("[data-block-id]")].find(x=>x.dataset.blockId===e.data.block);if(b){const r=b.getBoundingClientRect();(r.bottom<40||r.top>innerHeight-40)&&b.scrollIntoView({block:"center"})}})}
})();</script>`;
}

function shell(title: string, body: string, ctx: RenderCtx) {
  const font = FONTS[ctx.theme.font] ?? FONTS.system;
  const previewCss = ctx.mode === "preview" ? `[data-block-id]{position:relative;cursor:pointer}[data-block-id]:hover{outline:2px dashed color-mix(in srgb,var(--p) 60%,transparent);outline-offset:-2px}[data-block-id="${esc(ctx.selectedId ?? "")}"]{outline:3px solid var(--p);outline-offset:-3px}` : "";
  const st = ctx.site ?? {};
  const seo = ctx.seo ?? {};
  const live = ctx.mode === "live";
  const desc = seo.description ? esc(seo.description) : "";
  const og = safeImage(seo.image);
  const fav = safeImage(st.favicon);
  const pixel = live && st.metaPixelId && /^\d{6,20}$/.test(st.metaPixelId) ? st.metaPixelId : "";
  const ga = live && st.gaId && /^G-[A-Z0-9]{4,15}$/i.test(st.gaId) ? st.gaId : "";
  const wa = str(st.whatsapp).replace(/\D/g, "");
  const ms = str(st.messenger).trim().replace(/^https?:\/\/(www\.)?(m\.me|facebook\.com|messenger\.com\/t)\//i, "").replace(/[^\w.-]/g, "");
  const fab = st.chatButton && (wa || ms) ? `<div class="fab">${wa ? `<a class="wa" href="https://wa.me/${wa}" target="_blank" rel="noopener" aria-label="WhatsApp">WA</a>` : ""}${ms ? `<a class="ms" href="https://m.me/${esc(ms)}" target="_blank" rel="noopener" aria-label="Messenger">MSG</a>` : ""}</div>` : "";
  const head = [
    desc ? `<meta name="description" content="${desc}">` : "",
    `<meta property="og:title" content="${esc(seo.title || title)}"><meta property="og:site_name" content="${esc(ctx.siteName)}"><meta property="og:type" content="${seo.type ?? "website"}">`,
    desc ? `<meta property="og:description" content="${desc}">` : "",
    og ? `<meta property="og:image" content="${esc(og)}">` : "",
    `<meta name="twitter:card" content="${og ? "summary_large_image" : "summary"}">`,
    seo.url ? `<link rel="canonical" href="${esc(seo.url)}"><meta property="og:url" content="${esc(seo.url)}">` : "",
    live && seo.data ? `<script type="application/ld+json">${JSON.stringify(seo.data).replace(/</g, "\\u003c")}</script>` : "",
    fav ? `<link rel="icon" href="${esc(fav)}">` : "",
    pixel ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixel}');fbq('track','PageView');</script>` : "",
    ga ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}');</script>` : "",
  ].join("");
  const widget = live && st.chatWidget && ctx.widgetKey && /^wk_[\w-]+$/.test(ctx.widgetKey) ? `<script src="/widget.js" data-key="${ctx.widgetKey}" async></script>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(seo.title || title)}</title>${head}
${font.href ? `<link rel="stylesheet" href="${font.href}">` : ""}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600&display=swap">
<style>${css(ctx.theme)}${previewCss}</style></head><body>${body}${widget ? "" : fab}${cartScript(ctx)}${widget}</body></html>`;
}

/** Every block sits in a wrapper that carries its style settings (background, spacing, which screens, section id). */
function wrapBlock(b: Block, ctx: RenderCtx) {
  const p = b.props ?? {};
  const cls = [
    p._bg && p._bg !== "default" ? `bg-${p._bg}` : "",
    p._space && p._space !== "normal" ? `sp-${p._space}` : "",
    p._hide === "phones only" ? "hide-desktop" : p._hide === "computers only" ? "hide-mobile" : "",
  ].filter((c) => /^[a-z-]+$/.test(c));
  const anchor = str(p._anchor).trim().replace(/^#/, "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const html = block(b, ctx);
  if (!cls.length && !anchor && ctx.mode !== "preview") return html;
  return `<div${ctx.mode === "preview" ? ` data-block-id="${esc(b.id)}"` : ""}${cls.length ? ` class="${cls.join(" ")}"` : ""}${anchor ? ` id="${anchor}"` : ""}>${html}</div>`;
}

const oneLine = (s: string, max = 160) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
};

/** What search engines and link previews show for a page that has no search text of its own. */
function pageSeo(blocks: Block[], ctx: RenderCtx): RenderCtx["seo"] {
  const seo = ctx.seo ?? {};
  const first = (...keys: string[]) => blocks.flatMap((b) => keys.map((k) => str(b.props?.[k]).trim())).find(Boolean) ?? "";
  return {
    ...seo,
    description: seo.description || oneLine(first("subheading", "body", "text")) || null,
    image: seo.image || blocks.map((b) => safeImage(b.props?.image)).find(Boolean) || ctx.products.flatMap((p) => p.images).map(safeImage).find(Boolean) || null,
    data: seo.url && ctx.currentPath === "/" ? { "@context": "https://schema.org", "@type": "OnlineStore", name: ctx.siteName, url: seo.url } : undefined,
  };
}

/** A product as search engines read it: price, stock and stars can show under the link. */
function productSeo(p: ProductLite, ctx: RenderCtx): RenderCtx["seo"] {
  const images = p.images.map(safeImage).filter(Boolean);
  const prices = p.variants.length ? p.variants.map((v) => v.pricePaisa ?? p.pricePaisa) : [p.pricePaisa];
  const [low, high] = [Math.min(...prices) / 100, Math.max(...prices) / 100];
  const stock = p.variants.length ? p.variants.some((v) => v.stock > 0) : p.stock > 0;
  const offer = { priceCurrency: ctx.currency, availability: `https://schema.org/${stock ? "InStock" : "OutOfStock"}`, url: ctx.seo?.url ?? undefined };
  return {
    ...ctx.seo,
    type: "product",
    description: oneLine(p.description ?? "") || `${p.name}, ${money(p.pricePaisa, ctx)} at ${ctx.siteName}.`,
    image: images[0] ?? null,
    data: {
      "@context": "https://schema.org",
      "@type": "Product",
      name: p.name,
      sku: p.sku,
      description: p.description ?? undefined,
      image: images.length ? images : undefined,
      offers: low === high ? { "@type": "Offer", price: low, ...offer } : { "@type": "AggregateOffer", lowPrice: low, highPrice: high, offerCount: prices.length, ...offer },
      aggregateRating: p.rating ? { "@type": "AggregateRating", ratingValue: p.rating.average, reviewCount: p.rating.count } : undefined,
      review: p.reviews?.slice(0, 5).map((r) => ({ "@type": "Review", author: { "@type": "Person", name: r.name }, reviewRating: { "@type": "Rating", ratingValue: r.rating }, datePublished: r.createdAt, reviewBody: r.text ?? undefined })),
    },
  };
}

export function renderPage(page: { title: string; blocks: Block[] }, ctx: RenderCtx) {
  ctx = { ...ctx, seo: pageSeo(page.blocks, ctx) };
  const body = page.blocks.length ? page.blocks.map((b) => wrapBlock(b, ctx)).join("") : `<div class="wrap sec"><p class="muted">This page is empty. Drag blocks in from the left.</p></div>`;
  return shell(page.title === "Home" ? ctx.siteName : `${page.title}, ${ctx.siteName}`, body, ctx);
}

/** Automatic product page at /p/<sku>, wrapped in the home page's header and footer. */
export function renderProductPage(p: ProductLite, home: Block[], ctx: RenderCtx) {
  const head = home.filter((b) => b.type === "announcement" || b.type === "header").map((b) => block(b, ctx)).join("");
  const foot = home.filter((b) => b.type === "footer").map((b) => block(b, ctx)).join("");
  const imgs = p.images.map(safeImage).filter(Boolean);
  const inStock = p.variants.length ? p.variants.some((v) => v.stock > 0) : p.stock > 0;
  const data = JSON.stringify({ id: p.id, name: p.name, price: p.pricePaisa, variants: p.variants.filter((v) => v.stock > 0).map((v) => ({ id: v.id, name: v.name, price: v.pricePaisa ?? p.pricePaisa })) });
  const body = `${head}<main class="wrap pdp"><div>${imgs.length ? `<img id="main-img" class="split__img" src="${esc(imgs[0])}" alt="${esc(p.name)}"><div class="pdp__thumbs">${imgs.map((u) => `<img src="${esc(u)}" alt="" onclick="document.getElementById('main-img').src=this.src">`).join("")}</div>` : `<div class="ph ph--big">${esc(initials(p.name))}</div>`}</div>
    <div><h1>${esc(p.name)}</h1><p class="price">${money(p.pricePaisa, ctx)}</p>
    ${p.variants.length ? `<div><label for="v">Choose</label><br><select id="v" data-variant="${esc(p.id)}">${p.variants.map((v) => `<option value="${esc(v.id)}" ${v.stock > 0 ? "" : "disabled"}>${esc(v.name)}${v.pricePaisa ? `, ${money(v.pricePaisa, ctx)}` : ""}${v.stock > 0 ? "" : " (out of stock)"}</option>`).join("")}</select></div>` : ""}
    ${inStock ? `<p><button class="btn" type="button" data-add='${esc(data)}'>Add to cart</button> <button class="btn btn--ghost" type="button" data-open-cart>View cart</button></p>` : `<p class="muted">Out of stock right now.</p>`}
    ${p.rating ? `<p>${stars(p.rating.average)} ${p.rating.average} · ${p.rating.count} review${p.rating.count === 1 ? "" : "s"}</p>` : ""}
    ${p.description ? paras(p.description) : ""}<p class="muted">SKU ${esc(p.sku)}</p></div></main>
    ${ctx.reviewsEnabled === false ? "" : `<section class="wrap reviews" id="reviews"><h2>Reviews</h2>
      ${(p.reviews ?? []).map((r) => `<article class="review">${stars(r.rating)} <strong>${esc(r.name)}</strong>${r.verified ? ` <small class="muted">· bought it</small>` : ""} <small class="muted">· ${new Date(r.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</small>${r.text ? `<p>${esc(r.text)}</p>` : ""}${r.reply ? `<p class="reply"><strong>${esc(ctx.siteName)}:</strong> ${esc(r.reply)}</p>` : ""}</article>`).join("") || `<p class="muted">No reviews yet. Be the first.</p>`}
      <form class="oform" data-review-form data-product="${esc(p.id)}" style="margin-top:20px"><h3>Write a review</h3>
        <div class="rate-pick" role="radiogroup" aria-label="Rating">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="r${n}" value="${n}" ${n === 5 ? "checked" : ""}><label for="r${n}" title="${n} star${n > 1 ? "s" : ""}">★</label>`).join("")}</div>
        <div class="two"><div class="field"><label>Your name</label><input name="name" required maxlength="80"></div><div class="field"><label>Phone (to show you bought it)</label><input name="phone" inputmode="tel" maxlength="20"></div></div>
        <div class="field"><label>Your review</label><textarea name="text" rows="3" maxlength="1000"></textarea></div>
        <button class="btn" type="submit">Send review</button></form></section>`}${foot}`;
  return shell(`${p.name}, ${ctx.siteName}`, body, { ...ctx, seo: productSeo(p, ctx) });
}

/** Built-in inquiry page at /inquiry, for shops that did not make their own. */
export function renderInquiryPage(home: Block[], ctx: RenderCtx) {
  const head = home.filter((b) => b.type === "announcement" || b.type === "header").map((b) => block(b, ctx)).join("");
  const foot = home.filter((b) => b.type === "footer").map((b) => block(b, ctx)).join("");
  return shell(`Inquiry, ${ctx.siteName}`, `${head}${inquiryForm({ heading: "Send us an inquiry", text: "Bulk orders, corporate gifts, custom work: tell us what you need and we will send a price.", audience: "everyone", askQuantity: true, askBudget: true, askDate: true })}${foot}`, ctx);
}

export function renderNotFound(siteName: string, message: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(siteName)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fbf8f4;color:#2b2420;text-align:center}</style></head>
<body><div><h1>${esc(siteName)}</h1><p>${esc(message)}</p></div></body></html>`;
}
