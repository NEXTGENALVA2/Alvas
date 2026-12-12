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

function productCard(p: ProductLite, ctx: RenderCtx) {
  const img = safeImage(p.images[0]);
  const inStock = p.stock > 0 || p.variants.some((v) => v.stock > 0);
  const href = `${ctx.basePath}/p/${encodeURIComponent(p.sku)}`;
  return `<article class="card">
    <a class="card__img" href="${href}">${img ? `<img src="${esc(img)}" alt="${esc(p.name)}" loading="lazy">` : `<span class="ph">${esc(initials(p.name))}</span>`}</a>
    <div class="card__body"><a class="card__name" href="${href}">${esc(p.name)}</a><div class="card__price">${money(p.pricePaisa, ctx)}</div>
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
@media (max-width:800px){.hero__grid,.split,.pdp{grid-template-columns:1fr}.cols-3,.cols-4{grid-template-columns:repeat(2,1fr)}.menu{display:none}}
${""}`;
}

function cartScript(ctx: RenderCtx) {
  // Plain browser script: cart in localStorage, checkout posts to the storefront API.
  return `<script>(()=>{const SLUG=${JSON.stringify(ctx.slug)},CUR=${JSON.stringify(ctx.currency)},PREVIEW=${ctx.mode === "preview"};
const KEY="cart:"+SLUG,$=s=>document.querySelector(s),fmt=m=>{try{return new Intl.NumberFormat(CUR==="BDT"?"en-IN":"en-US",{style:"currency",currency:CUR,maximumFractionDigits:2}).format(m/100)}catch(e){return CUR+" "+(m/100)}};
let cart=[];try{cart=JSON.parse(localStorage.getItem(KEY)||"[]")}catch(e){}
const save=()=>{localStorage.setItem(KEY,JSON.stringify(cart));draw()};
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
'<div class="pay"><label><input type="radio" name="payment" value="COD" checked> Cash on delivery</label><label><input type="radio" name="payment" value="ONLINE"> Pay online</label></div>'+
'<button class="btn" style="width:100%" type="submit">Place order</button></form>';}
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
try{const r=await fetch("/api/v1/storefront/"+SLUG+"/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items:cart.map(l=>({productId:l.productId,variantId:l.variantId||undefined,quantity:l.qty})),name:f.get("name"),phone:f.get("phone"),address:f.get("address"),note:f.get("note")||undefined,payment:f.get("payment")})});
const d=await r.json();if(!r.ok)throw new Error(d.message||"Could not place the order");cart=[];save();
if(d.payUrl){location.href=d.payUrl;return}
$("#cartbody").innerHTML='<h3>Thank you!</h3><p>Order <strong>#'+d.number+'</strong> is placed. Total '+fmt(d.totalPaisa)+'. We will call you to confirm.</p>';}
catch(err){toast(err.message);btn.disabled=false;btn.textContent="Place order"}});
draw();
if(PREVIEW){document.addEventListener("click",e=>{const a=e.target.closest("a");if(a)e.preventDefault();const s=e.target.closest("[data-block-id]");if(s)parent.postMessage({type:"dk-select-block",id:s.dataset.blockId},"*")},true)}
})();</script>`;
}

function shell(title: string, body: string, ctx: RenderCtx) {
  const font = FONTS[ctx.theme.font] ?? FONTS.system;
  const previewCss = ctx.mode === "preview" ? `[data-block-id]{position:relative;cursor:pointer}[data-block-id]:hover{outline:2px dashed color-mix(in srgb,var(--p) 60%,transparent);outline-offset:-2px}[data-block-id="${esc(ctx.selectedId ?? "")}"]{outline:3px solid var(--p);outline-offset:-3px}` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
${font.href ? `<link rel="stylesheet" href="${font.href}">` : ""}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600&display=swap">
<style>${css(ctx.theme)}${previewCss}</style></head><body>${body}${cartScript(ctx)}</body></html>`;
}

const wrapBlock = (b: Block, ctx: RenderCtx) => (ctx.mode === "preview" ? `<div data-block-id="${esc(b.id)}">${block(b, ctx)}</div>` : block(b, ctx));

export function renderPage(page: { title: string; blocks: Block[] }, ctx: RenderCtx) {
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
    ${p.description ? paras(p.description) : ""}<p class="muted">SKU ${esc(p.sku)}</p></div></main>${foot}`;
  return shell(`${p.name}, ${ctx.siteName}`, body, ctx);
}

export function renderNotFound(siteName: string, message: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(siteName)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fbf8f4;color:#2b2420;text-align:center}</style></head>
<body><div><h1>${esc(siteName)}</h1><p>${esc(message)}</p></div></body></html>`;
}
