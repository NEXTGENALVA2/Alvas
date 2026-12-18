/* Dakghor: newer screens (POS, inventory, couriers and payments, profit and loss, ads, call center, website builder).
   Each screen fetches its own data through window.API and draws into #main. app.js routes to window.SCREENS[mod]. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const U = () => window.UI;
  const main = () => document.getElementById("main");
  const icon = (id, s = 18) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const toast = (t) => U().toast(t);
  const fail = (e) => U().fail(e);
  const debounce = (fn, ms) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };
  /** Money from a minor unit. Taka keeps the prototype's ৳ style. */
  const money = (minor, cur = "BDT") => {
    const v = Math.round(minor) / 100;
    if (cur === "BDT") return `<span class="tk">৳</span>${v.toLocaleString("en-IN", Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    try { return esc(new Intl.NumberFormat("en-US", { style: "currency", currency: cur }).format(v)); } catch { return `${esc(cur)} ${v.toFixed(2)}`; }
  };
  const tk = (paisa) => money(paisa, "BDT");
  const num = (n) => Number(n || 0).toLocaleString("en-IN");
  const pct = (n) => `${(Math.round(n * 10) / 10).toLocaleString("en-IN")}%`;
  const when = (d) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const dur = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
  const loading = (label = "Loading") => { main().innerHTML = `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 5 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">${label}</span></div>`; };
  const stale = (mod) => U().parse().mod !== mod;
  const head = (title, sub, actions = "") => `<div class="page__head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${actions ? `<div class="page__actions">${actions}</div>` : ""}</div>`;

  const SCREENS = {};
  window.SCREENS = SCREENS;

  /* =====================================================================
     POINT OF SALE
     ===================================================================== */
  const pos = { cart: [], products: [], discount: 0, tax: 0, payments: [{ method: "cash", amount: "" }], customer: { name: "", phone: "" }, allowDue: false, shift: null, last: null, filter: "" };
  const METHODS = [["cash", "Cash"], ["card", "Card"], ["bkash", "bKash"], ["nagad", "Nagad"], ["rocket", "Rocket"], ["bank", "Bank"]];
  const posTotals = () => {
    const sub = pos.cart.reduce((n, l) => n + l.qty * l.price, 0);
    const disc = Math.min(sub, Math.round((Number(pos.discount) || 0) * 100));
    const tax = Math.round(((sub - disc) * (Number(pos.tax) || 0)) / 100);
    const total = sub - disc + tax;
    const tendered = pos.payments.reduce((n, p) => n + Math.round((Number(p.amount) || 0) * 100), 0);
    return { sub, disc, tax, total, tendered, change: Math.max(0, tendered - total), due: Math.max(0, total - tendered) };
  };

  SCREENS.pos = async () => {
    loading("Loading the counter");
    try {
      const [products, shift, locs] = await Promise.all([API.get("/products?active=true"), API.get("/pos/shifts/current"), API.get("/locations").catch(() => [])]);
      pos.products = products; pos.shift = shift;
      // The outlet this counter sells from: its stock goes down with each sale. Remembered on this computer.
      pos.locations = locs.filter((l) => l.active !== false);
      const saved = localStorage.getItem("dk_outlet");
      pos.outlet = pos.locations.some((l) => l.id === saved) ? saved : (pos.locations.find((l) => l.isDefault) || pos.locations[0] || {}).id || null;
    } catch (e) { fail(e); }
    if (stale("pos")) return;
    drawPos();
    setTimeout(() => $("#pos-scan")?.focus(), 50);
  };

  /** Units at the outlet this counter sells from (the whole stock when the shop has one outlet or hasn't split it yet). */
  const posStock = (p, v) => {
    const levels = (v || p).levels || {};
    if (!pos.outlet || !pos.locations || pos.locations.length < 2 || !Object.keys(p.levels || {}).length && !(p.variants || []).some((x) => Object.keys(x.levels || {}).length)) return (v || p).stock;
    return levels[pos.outlet] || 0;
  };
  function drawPos() {
    const t = posTotals();
    const f = pos.filter.toLowerCase();
    const list = pos.products.filter((p) => !f || (p.name + p.sku + (p.barcode || "")).toLowerCase().includes(f));
    const s = pos.shift;
    main().innerHTML = `<div class="page pos-page">
      ${head("Point of sale", "Sell at the counter. Stock, profit and the cash drawer update with every sale.", `
        ${pos.locations && pos.locations.length > 1 ? `<label class="visually-hidden" for="pos-outlet">Selling from</label><select id="pos-outlet" class="select select--sm" title="The outlet this counter sells from">${pos.locations.map((l) => `<option value="${l.id}" ${l.id === pos.outlet ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>` : ""}
        ${s ? `<span class="chip chip--ink">${icon("i-register", 12)}${esc(s.shift.register)} open, ${s.salesCount} sales, ${tk(s.salesPaisa)}</span><button class="btn btn--quiet btn--sm" type="button" data-close-shift>Close register</button>`
          : `<button class="btn btn--quiet btn--sm" type="button" data-open-shift>Open register</button>`}
        <a class="btn btn--plain btn--sm" href="#/orders">Today's sales in Orders</a>`)}
      <div class="pos">
        <section class="pos__shelf" aria-label="Products">
          <div class="pos__scan">
            <label class="visually-hidden" for="pos-scan">Scan a barcode or type a name</label>
            ${icon("i-search", 16)}<input id="pos-scan" class="input" placeholder="Scan a barcode, or type a name or SKU, then Enter" autocomplete="off" value="${esc(pos.filter)}">
            <kbd>F2</kbd>
          </div>
          <div class="pos__grid">${list.map((p) => `
            <button class="pos__tile" type="button" data-pick="${p.id}" ${p.stock <= 0 && !p.variants.some((v) => v.stock > 0) ? "disabled" : ""}>
              <span class="pos__tile-name">${esc(p.name)}</span>
              <span class="pos__tile-meta"><span class="fig">${tk(p.pricePaisa)}</span><span class="${posStock(p) <= 5 ? "low" : ""}">${p.variants.length ? `${p.variants.length} options` : `${posStock(p)} left${pos.locations && pos.locations.length > 1 ? " here" : ""}`}</span></span>
            </button>`).join("") || `<div class="empty"><h2>No products match</h2><p>Add products in Inventory, or clear the search.</p></div>`}</div>
        </section>
        <section class="pos__ticket" aria-label="Current sale">
          <div class="pos__lines">${pos.cart.length ? pos.cart.map((l, i) => `
            <div class="pos__line"><div><strong>${esc(l.name)}</strong><span class="muted fig">${tk(l.price)} each${l.price !== l.list ? " (changed)" : ""}</span></div>
              <div class="qty"><button class="icon-btn" type="button" data-q="${i}" data-d="-1" aria-label="One less">−</button><span class="fig">${l.qty}</span><button class="icon-btn" type="button" data-q="${i}" data-d="1" aria-label="One more">+</button></div>
              <button class="btn btn--plain btn--sm fig" type="button" data-price="${i}" title="Change the price">${tk(l.qty * l.price)}</button></div>`).join("") : `<p class="muted pos__empty">Scan or tap a product to start a sale.</p>`}</div>
          <div class="pos__adjust">
            <div class="field"><label for="pos-disc">Discount ৳</label><input id="pos-disc" class="input fig" inputmode="decimal" value="${esc(pos.discount || "")}" placeholder="0"></div>
            <div class="field"><label for="pos-tax">VAT %</label><input id="pos-tax" class="input fig" inputmode="decimal" value="${esc(pos.tax || "")}" placeholder="0"></div>
            <div class="field"><label for="pos-phone">Customer phone</label><input id="pos-phone" class="input" inputmode="tel" value="${esc(pos.customer.phone)}" placeholder="Optional"></div>
            <div class="field"><label for="pos-name">Name</label><input id="pos-name" class="input" value="${esc(pos.customer.name)}" placeholder="Walk-in"></div>
          </div>
          <dl class="pos__sum">
            <dt>Items</dt><dd class="fig">${tk(t.sub)}</dd>
            ${t.disc ? `<dt>Discount</dt><dd class="fig">−${tk(t.disc)}</dd>` : ""}
            ${t.tax ? `<dt>VAT</dt><dd class="fig">${tk(t.tax)}</dd>` : ""}
            <dt class="pos__total">Total</dt><dd class="pos__total fig">${tk(t.total)}</dd>
          </dl>
          <div class="pos__pay">${pos.payments.map((p, i) => `
            <div class="pos__payrow"><select class="select" data-pm="${i}" aria-label="Payment method">${METHODS.map(([k, l]) => `<option value="${k}" ${p.method === k ? "selected" : ""}>${l}</option>`).join("")}</select>
              <input class="input fig" data-pa="${i}" inputmode="decimal" placeholder="Amount" value="${esc(p.amount)}" aria-label="Amount">
              ${pos.payments.length > 1 ? `<button class="icon-btn" type="button" data-pr="${i}" aria-label="Remove">${icon("i-trash", 16)}</button>` : ""}</div>`).join("")}
            <div class="pos__quick"><button class="chip" type="button" data-exact>Exact</button>${[500, 1000, 2000, 5000].filter((v) => v * 100 >= t.total).slice(0, 3).map((v) => `<button class="chip" type="button" data-cash="${v}">৳${num(v)}</button>`).join("")}<button class="chip" type="button" data-split>+ Split payment</button></div>
          </div>
          <div class="pos__result ${t.due ? "is-due" : ""}">${t.tendered === 0 ? `<span>Take payment</span>` : t.due ? `<span>Still to pay</span><strong class="fig">${tk(t.due)}</strong>` : `<span>Change</span><strong class="fig">${tk(t.change)}</strong>`}</div>
          ${t.due && t.tendered >= 0 ? `<label class="check"><input type="checkbox" id="pos-due" ${pos.allowDue ? "checked" : ""}>Give the rest on due (baki). Needs a phone number.</label>` : ""}
          <div class="page__actions"><button class="btn pos__go" type="button" data-sell ${pos.cart.length ? "" : "disabled"}>Complete sale ${pos.cart.length ? tk(t.total) : ""}</button><button class="btn btn--plain btn--sm" type="button" data-clear ${pos.cart.length ? "" : "disabled"}>Clear</button></div>
          ${pos.last ? `<div class="pos__last">${icon("i-check", 14)}Sale #${pos.last.number}: ${tk(pos.last.totalPaisa)}${pos.last.changePaisa ? `, change ${tk(pos.last.changePaisa)}` : ""}${pos.last.duePaisa ? `, ${tk(pos.last.duePaisa)} due` : ""} <button class="btn btn--quiet btn--sm" type="button" data-receipt="${pos.last.orderId}">Print receipt</button></div>` : ""}
        </section>
      </div></div>`;
    bindPos();
  }

  function addToCart(p, v) {
    const key = p.id + (v ? ":" + v.id : "");
    const stock = v ? v.stock : p.stock;
    const line = pos.cart.find((l) => l.key === key);
    if ((line ? line.qty : 0) + 1 > stock) { toast(`Only ${stock} of ${p.name}${v ? ` (${v.name})` : ""} in stock.`); return; }
    if (line) line.qty++;
    else { const price = v && v.pricePaisa != null ? v.pricePaisa : p.pricePaisa; pos.cart.push({ key, productId: p.id, variantId: v ? v.id : undefined, name: p.name + (v ? ` (${v.name})` : ""), qty: 1, price, list: price }); }
    pos.last = null;
    drawPos();
  }

  function pickProduct(p) {
    const opts = p.variants.filter((v) => v.stock > 0);
    if (!p.variants.length) return addToCart(p, null);
    if (opts.length === 1) return addToCart(p, opts[0]);
    const choice = prompt(`${p.name}: which one?\n${opts.map((v, i) => `${i + 1}. ${v.name} (${v.stock} left)`).join("\n")}`, "1");
    const v = opts[Number(choice) - 1]; if (v) addToCart(p, v);
  }

  function bindPos() {
    $("#pos-outlet")?.addEventListener("change", (e) => { pos.outlet = e.target.value; localStorage.setItem("dk_outlet", pos.outlet); drawPos(); toast(`Selling from ${e.target.selectedOptions[0].textContent}.`); });
    const m = main();
    const scan = $("#pos-scan");
    scan.addEventListener("input", debounce(() => { pos.filter = scan.value; const at = scan.selectionStart; drawPos(); const n = $("#pos-scan"); n.focus(); n.setSelectionRange(at, at); }, 200));
    scan.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter") return; e.preventDefault();
      const code = scan.value.trim(); if (!code) return;
      try {
        const r = await API.get(`/pos/lookup?code=${encodeURIComponent(code)}`);
        pos.filter = ""; addToCart(r.product, r.variant || (r.product.variants.length ? r.product.variants.find((v) => v.stock > 0) : null));
      } catch {
        const hits = pos.products.filter((p) => (p.name + p.sku).toLowerCase().includes(code.toLowerCase()));
        if (hits.length === 1) { pos.filter = ""; pickProduct(hits[0]); } else toast(hits.length ? "More than one product matches. Tap the one you want." : `Nothing with code ${code}.`);
      }
      setTimeout(() => $("#pos-scan")?.focus(), 0);
    });
    $$("[data-pick]", m).forEach((b) => b.addEventListener("click", () => pickProduct(pos.products.find((p) => p.id === b.dataset.pick))));
    $$("[data-q]", m).forEach((b) => b.addEventListener("click", () => { const l = pos.cart[+b.dataset.q]; l.qty += +b.dataset.d; if (l.qty < 1) pos.cart.splice(+b.dataset.q, 1); drawPos(); }));
    $$("[data-price]", m).forEach((b) => b.addEventListener("click", () => { const l = pos.cart[+b.dataset.price]; const v = prompt(`Price for one ${l.name} (৳)`, l.price / 100); if (v === null || v === "" || isNaN(+v)) return; l.price = Math.round(+v * 100); drawPos(); }));
    const keep = (id, fn) => { const el = $(id); el?.addEventListener("change", () => { fn(el); drawPos(); }); };
    keep("#pos-disc", (el) => (pos.discount = el.value));
    keep("#pos-tax", (el) => (pos.tax = el.value));
    keep("#pos-phone", (el) => (pos.customer.phone = el.value.trim()));
    keep("#pos-name", (el) => (pos.customer.name = el.value.trim()));
    $$("[data-pm]", m).forEach((s) => s.addEventListener("change", () => { pos.payments[+s.dataset.pm].method = s.value; }));
    $$("[data-pa]", m).forEach((s) => s.addEventListener("change", () => { pos.payments[+s.dataset.pa].amount = s.value; drawPos(); }));
    $$("[data-pr]", m).forEach((b) => b.addEventListener("click", () => { pos.payments.splice(+b.dataset.pr, 1); drawPos(); }));
    $("[data-exact]")?.addEventListener("click", () => { const t = posTotals(); const others = pos.payments.slice(0, -1).reduce((n, p) => n + Math.round((Number(p.amount) || 0) * 100), 0); pos.payments[pos.payments.length - 1].amount = String(Math.max(0, t.total - others) / 100); drawPos(); });
    $$("[data-cash]", m).forEach((b) => b.addEventListener("click", () => { pos.payments = [{ method: "cash", amount: b.dataset.cash }]; drawPos(); }));
    $("[data-split]")?.addEventListener("click", () => { pos.payments.push({ method: "bkash", amount: "" }); drawPos(); });
    $("#pos-due")?.addEventListener("change", (e) => { pos.allowDue = e.target.checked; });
    $("[data-clear]")?.addEventListener("click", () => { Object.assign(pos, { cart: [], discount: 0, tax: 0, payments: [{ method: "cash", amount: "" }], customer: { name: "", phone: "" }, allowDue: false }); drawPos(); });
    $("[data-sell]")?.addEventListener("click", async (e) => {
      const b = e.currentTarget; const t = posTotals();
      if (t.tendered === 0 && !pos.allowDue) { pos.payments = [{ method: pos.payments[0].method, amount: String(t.total / 100) }]; }
      b.disabled = true; b.setAttribute("aria-busy", "true");
      try {
        const r = await API.post("/pos/sales", {
          items: pos.cart.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.qty, unitPrice: l.price !== l.list ? l.price / 100 : undefined })),
          discount: Number(pos.discount) || 0, taxPercent: Number(pos.tax) || 0,
          payments: pos.payments.filter((p) => Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Number(p.amount) })),
          customer: pos.customer.phone || pos.customer.name ? pos.customer : null, allowDue: pos.allowDue,
          locationId: pos.outlet || undefined,
        });
        pos.last = r;
        Object.assign(pos, { cart: [], discount: 0, tax: 0, payments: [{ method: "cash", amount: "" }], customer: { name: "", phone: "" }, allowDue: false });
        const [products, shift] = await Promise.all([API.get("/products?active=true"), API.get("/pos/shifts/current")]);
        pos.products = products; pos.shift = shift;
        toast(`Sale #${r.number} done.${r.changePaisa ? ` Give ৳${num(r.changePaisa / 100)} change.` : ""}`);
        drawPos(); $("#pos-scan")?.focus();
      } catch (err) { b.disabled = false; b.removeAttribute("aria-busy"); fail(err); }
    });
    $("[data-receipt]")?.addEventListener("click", (e) => API.openHtml(`/pos/sales/${e.currentTarget.dataset.receipt}/receipt`).catch(fail));
    $("[data-open-shift]")?.addEventListener("click", async () => {
      const v = prompt("Cash in the drawer to start with (৳)", "0"); if (v === null) return;
      try { pos.shift = await API.post("/pos/shifts", { openingCash: Number(v) || 0 }); toast("Register open."); drawPos(); } catch (err) { fail(err); }
    });
    $("[data-close-shift]")?.addEventListener("click", async () => {
      const s = pos.shift;
      const v = prompt(`Count the cash in the drawer.\nExpected: ৳${num(s.expectedCashPaisa / 100)} (opening ৳${num(s.shift.openingCashPaisa / 100)} + cash sales)\nCounted (৳):`); if (v === null || v === "") return;
      try {
        const r = await API.post(`/pos/shifts/${s.shift.id}/close`, { countedCash: Number(v) || 0 });
        toast(r.differencePaisa === 0 ? "Register closed. Cash matches." : `Register closed. Cash is ${r.differencePaisa > 0 ? "over" : "short"} by ৳${num(Math.abs(r.differencePaisa) / 100)}.`);
        pos.shift = null; drawPos();
      } catch (err) { fail(err); }
    });
  }
  document.addEventListener("keydown", (e) => { if (e.key === "F2" && U()?.parse().mod === "pos") { e.preventDefault(); $("#pos-scan")?.focus(); } });

  /* =====================================================================
     INVENTORY
     ===================================================================== */
  const inv = { list: [], sel: null, q: "" };
  SCREENS.inventory = async (r) => {
    loading("Loading products");
    try { inv.list = await API.get("/products"); } catch (e) { fail(e); }
    if (stale("inventory")) return;
    inv.sel = r.id === "new" ? "new" : inv.list.find((p) => p.id === r.id) || null;
    drawInventory();
  };
  function drawInventory() {
    const q = inv.q.toLowerCase();
    const rows = inv.list.filter((p) => !q || (p.name + p.sku + (p.barcode || "")).toLowerCase().includes(q));
    const value = inv.list.reduce((n, p) => n + p.stock * (p.costPaisa || 0), 0);
    const noCost = inv.list.filter((p) => p.active && !p.costPaisa).length;
    const p = inv.sel === "new" ? { name: "", sku: "", barcode: "", pricePaisa: 0, costPaisa: 0, stock: 0, description: "", images: [], active: true, variants: [] } : inv.sel;
    main().innerHTML = `<div class="page">
      ${head("Inventory", `${inv.list.length} products. Stock worth ${tk(value)} at cost.${noCost ? ` <strong>${noCost} have no cost price</strong>, so their profit shows as the full price.` : ""}`, `<a class="btn btn--sm" href="#/inventory/new">${icon("i-plus", 14)}Add product</a>`)}
      <div class="orders">
        <div>
          <div class="list__filter inv-search">${icon("i-search", 16)}<label class="visually-hidden" for="inv-q">Search products</label><input id="inv-q" class="input" type="search" placeholder="Search by name, SKU or barcode" value="${esc(inv.q)}"></div>
          <div class="table-wrap"><table class="table">
            <thead><tr><th scope="col">Product</th><th scope="col" class="hide-sm">Barcode</th><th scope="col" class="num">Price</th><th scope="col" class="num hide-sm">Cost</th><th scope="col" class="num">Margin</th><th scope="col" class="num">Stock</th></tr></thead>
            <tbody>${rows.map((x) => { const margin = x.pricePaisa ? ((x.pricePaisa - (x.costPaisa || 0)) / x.pricePaisa) * 100 : 0; return `<tr data-href="#/inventory/${x.id}" ${inv.sel && inv.sel.id === x.id ? 'aria-selected="true"' : ""}>
              <td><a href="#/inventory/${x.id}">${esc(x.name)}</a><br><span class="muted fig">${esc(x.sku)}</span>${x.active ? "" : ` <span class="chip chip--quiet">Archived</span>`}</td>
              <td class="hide-sm fig muted">${esc(x.barcode || "–")}</td><td class="num fig">${tk(x.pricePaisa)}</td><td class="num fig hide-sm">${x.costPaisa ? tk(x.costPaisa) : `<span class="chip chip--warn">Not set</span>`}</td>
              <td class="num fig">${x.costPaisa ? pct(margin) : "–"}</td><td class="num fig ${x.stock === 0 ? "warn" : x.lowStock ? "low" : ""}">${x.stock}${x.variants.length ? `<br><span class="muted">${x.variants.map((v) => `${esc(v.name)} ${v.stock}`).join(", ")}</span>` : ""}</td></tr>`; }).join("")}</tbody></table></div>
        </div>
        <aside class="desk-panel inv-panel" aria-label="Product details">${p ? productForm(p) : `<div class="empty"><h2>Pick a product</h2><p>Set its cost price so profit and loss is right, give it a barcode for the POS scanner, and adjust stock when goods arrive.</p></div>`}</aside>
      </div></div>`;
    $$("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
    const s = $("#inv-q"); s.addEventListener("input", debounce(() => { inv.q = s.value; drawInventory(); const n = $("#inv-q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200));
    bindProductForm(p);
  }
  function productForm(p) {
    const isNew = !p.id;
    return `<form class="inv-form" id="prod-form">
      <h2>${isNew ? "New product" : esc(p.name)}</h2>
      <div class="field"><label for="pf-name">Name</label><input id="pf-name" class="input" name="name" required value="${esc(p.name)}"></div>
      <div class="two"><div class="field"><label for="pf-sku">SKU</label><input id="pf-sku" class="input" name="sku" required value="${esc(p.sku)}"></div>
      <div class="field"><label for="pf-bar">Barcode</label><input id="pf-bar" class="input fig" name="barcode" value="${esc(p.barcode || "")}" placeholder="Scan it here"></div></div>
      <div class="two"><div class="field"><label for="pf-price">Selling price ৳</label><input id="pf-price" class="input fig" name="price" inputmode="decimal" required value="${p.pricePaisa / 100}"></div>
      <div class="field"><label for="pf-cost">Cost price ৳</label><input id="pf-cost" class="input fig" name="cost" inputmode="decimal" value="${(p.costPaisa || 0) / 100}"><span class="field__help">What you paid per unit</span></div></div>
      ${isNew ? `<div class="field"><label for="pf-stock">Stock</label><input id="pf-stock" class="input fig" name="stock" inputmode="numeric" value="0"></div>` : ""}
      <div class="field"><label for="pf-desc">Description</label><textarea id="pf-desc" class="textarea" name="description" rows="3">${esc(p.description || "")}</textarea></div>
      <div class="field"><label for="pf-img">Picture links</label><textarea id="pf-img" class="textarea" name="images" rows="2" placeholder="One https:// link per line">${esc((p.images || []).join("\n"))}</textarea><span class="field__help">Shown on your website and in the POS</span></div>
      ${isNew ? "" : `<label class="check"><input type="checkbox" name="active" ${p.active ? "checked" : ""}>Selling (untick to archive)</label>`}
      <div class="page__actions"><button class="btn btn--sm" type="submit">${isNew ? "Add product" : "Save"}</button>${isNew ? `<a class="btn btn--plain btn--sm" href="#/inventory">Cancel</a>` : ""}</div>
    </form>
    ${isNew ? "" : `<div class="inv-stock"><h3>Stock: <span class="fig">${p.stock}</span></h3>
      <div class="two"><div class="field"><label for="st-ch">Change</label><input id="st-ch" class="input fig" inputmode="numeric" placeholder="+10 or -2"></div>
      <div class="field"><label for="st-why">Why</label><select id="st-why" class="select"><option>Goods received</option><option>Damaged</option><option>Counted, correcting</option><option>Returned by customer</option></select></div></div>
      ${p.variants.length ? `<div class="field"><label for="st-var">Option</label><select id="st-var" class="select"><option value="">The product itself</option>${p.variants.map((v) => `<option value="${v.id}">${esc(v.name)} (${v.stock})</option>`).join("")}</select></div>` : ""}
      <button class="btn btn--quiet btn--sm" type="button" data-adjust>Update stock</button></div>`}`;
  }
  function bindProductForm(p) {
    const f = $("#prod-form"); if (!f) return;
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = new FormData(f);
      const body = { name: d.get("name").trim(), sku: d.get("sku").trim(), barcode: d.get("barcode").trim() || null, priceTaka: Number(d.get("price")) || 0, costTaka: Number(d.get("cost")) || 0, description: d.get("description").trim() || undefined, images: d.get("images").split(/\s+/).filter((u) => /^https?:\/\//.test(u)) };
      try {
        if (!p.id) { const c = await API.post("/products", { ...body, stock: Number(d.get("stock")) || 0 }); toast(`${c.name} added.`); location.hash = `#/inventory/${c.id}`; }
        else { await API.patch(`/products/${p.id}`, { ...body, active: !!d.get("active") }); toast("Saved."); SCREENS.inventory({ id: p.id }); }
      } catch (err) { fail(err); }
    });
    $("[data-adjust]")?.addEventListener("click", async () => {
      const change = parseInt($("#st-ch").value, 10); if (!change) { toast("Type how many came in (+10) or went out (-2)."); return; }
      try { await API.post(`/products/${p.id}/stock`, { change, reason: $("#st-why").value, variantId: $("#st-var")?.value || undefined }); toast("Stock updated."); SCREENS.inventory({ id: p.id }); } catch (err) { fail(err); }
    });
  }

  /* =====================================================================
     COURIERS, PAYMENT GATEWAYS, CALLING, AD ACCOUNTS
     ===================================================================== */
  const STORE_TABS = [["couriers", "Couriers"], ["payment", "Payment gateways"], ["telephony", "Calling"], ["ads", "Ad accounts"]];
  const STORE_HELP = {
    couriers: "Connect every courier you use. Pick one when you book a pickup; the default is used by the AI. A courier without an API? Use “Other courier” and type its tracking number.",
    payment: "Customers get a payment link and see the gateways for their country: SSLCommerz, bKash or aamarPay for Bangladesh, PayPal or Stripe for buyers abroad. Set a charge currency for gateways that can't take taka.",
    telephony: "Customer calls ring in this browser. Use the Demo line to try it, or connect Twilio with your own number.",
    ads: "Connect your ad accounts to see monthly spend and results on Ads manager, and to count ad spend in profit and loss.",
  };
  SCREENS.store = async (r) => {
    const tab = STORE_TABS.some(([k]) => k === r.id) ? r.id : "couriers";
    loading("Loading settings");
    let providers = [], connected = [];
    try {
      [providers, connected] = tab === "couriers" ? await Promise.all([API.get("/couriers/providers"), API.get("/couriers")]) : await Promise.all([API.get(`/integrations/${tab}/providers`), API.get(`/integrations/${tab}`)]);
    } catch (e) { fail(e); }
    if (stale("store")) return;
    const open = r.q.get("connect");
    main().innerHTML = `<div class="page">
      ${head("Couriers and payments", "Connected accounts for delivery, payments, calls and ads. Keys are stored encrypted and never shown again.")}
      <div class="tabs" role="tablist">${STORE_TABS.map(([k, l]) => `<a class="tab" role="tab" href="#/store/${k}" aria-selected="${k === tab}">${l}<span class="fig">${k === tab ? connected.length : ""}</span></a>`).join("")}</div>
      <p class="muted store-help">${STORE_HELP[tab]}</p>
      <div class="providers">${providers.map((p) => providerCard(tab, p, connected.find((c) => c.provider === p.key), open === p.key)).join("") || `<div class="empty"><h2>Nothing for your country yet</h2></div>`}</div>
    </div>`;
    $$("[data-connect]").forEach((b) => b.addEventListener("click", () => { location.hash = `#/store/${tab}?connect=${b.dataset.connect}`; }));
    $$("form[data-provider]").forEach((f) => f.addEventListener("submit", (e) => saveProvider(e, tab)));
    $$("[data-disconnect]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`Disconnect ${b.dataset.name}? Saved keys are deleted.`)) return;
      try { await API.del(tab === "couriers" ? `/couriers/${b.dataset.disconnect}` : `/integrations/${tab}/${b.dataset.disconnect}`); toast(`${b.dataset.name} disconnected.`); SCREENS.store(U().parse()); } catch (err) { fail(err); }
    }));
    $$("[data-default]").forEach((b) => b.addEventListener("click", async () => {
      try { await (tab === "couriers" ? API.put(`/couriers/${b.dataset.default}`, { credentials: {}, isDefault: true }) : API.put(`/integrations/${tab}/${b.dataset.default}`, { credentials: {}, isDefault: true })); toast("Default changed."); SCREENS.store(U().parse()); } catch (err) { fail(err); }
    }));
    $$("[data-copy]").forEach((b) => b.addEventListener("click", () => navigator.clipboard?.writeText(b.dataset.copy).then(() => toast("Copied."))));
  };
  function providerCard(tab, p, c, open) {
    const status = c ? `<span class="chip ${c.active ? "chip--ink" : "chip--quiet"}">${c.active ? "Connected" : "Paused"}</span>${c.isDefault ? `<span class="chip chip--quiet">Default</span>` : ""}${c.lastError ? `<span class="chip chip--warn" title="${esc(c.lastError)}">Last sync failed</span>` : ""}` : "";
    const countries = p.countries.includes("*") ? "Any country" : p.countries.join(", ");
    const cfg = (c && c.config) || {};
    const hooks = c && (c.webhookUrl || c.webhooks);
    const hookList = c && c.webhooks ? Object.entries(c.webhooks) : c && c.webhookUrl ? [["status updates", c.webhookUrl]] : [];
    return `<article class="provider ${c ? "is-on" : ""}">
      <div class="provider__head"><div><h2>${esc(p.name)}</h2><p class="muted">${countries}${p.currencies ? ` · ${p.currencies.includes("*") ? "any currency" : esc(p.currencies.slice(0, 6).join(", ")) + (p.currencies.length > 6 ? "…" : "")}` : ""}${p.capabilities ? ` · ${p.capabilities.cod ? "cash on delivery" : "prepaid only"}${p.capabilities.webhook ? ", live status" : ""}` : ""}</p></div><div class="provider__state">${status}</div></div>
      ${open || (c && false) ? `<form class="provider__form" data-provider="${p.key}">
        ${p.credentials.map((f) => `<div class="field"><label for="f-${p.key}-${f.key}">${esc(f.label)}${f.required ? "" : " <span class='muted'>(optional)</span>"}</label>
          ${f.options ? `<select class="select" id="f-${p.key}-${f.key}" name="${f.key}">${f.options.map((o) => `<option ${c && c.credentials[f.key] === o ? "selected" : ""}>${o}</option>`).join("")}</select>`
            : `<input class="input" id="f-${p.key}-${f.key}" name="${f.key}" ${f.secret ? 'type="password" autocomplete="new-password"' : 'autocomplete="off"'} placeholder="${c && c.credentials[f.key] === "set" ? "Saved. Type to replace." : ""}" value="${c && !f.secret && c.credentials[f.key] ? esc(c.credentials[f.key]) : ""}">`}
          ${f.help ? `<span class="field__help">${esc(f.help)}</span>` : ""}</div>`).join("")}
        ${tab === "payment" ? `<div class="field"><label for="f-${p.key}-countries">Show to customers in</label><input class="input" id="f-${p.key}-countries" name="_countries" value="${esc((cfg.countries || p.countries).join(", "))}" placeholder="BD, or * for everyone"><span class="field__help">Country codes, comma separated. * means every country.</span></div>
          ${p.currencies && !p.currencies.includes("*") && !p.currencies.includes("BDT") ? `<div class="two"><div class="field"><label for="f-${p.key}-cc">Charge in</label><input class="input" id="f-${p.key}-cc" name="_chargeCurrency" value="${esc(cfg.chargeCurrency || "USD")}" maxlength="3"></div><div class="field"><label for="f-${p.key}-rate">1 ৳ =</label><input class="input fig" id="f-${p.key}-rate" name="_rate" inputmode="decimal" value="${esc(cfg.rate || "0.0082")}"><span class="field__help">Exchange rate you use</span></div></div>` : ""}` : ""}
        ${tab === "telephony" ? `<div class="field"><label for="f-${p.key}-greet">Greeting before ringing</label><input class="input" id="f-${p.key}-greet" name="_greeting" value="${esc(cfg.greeting || "")}" placeholder="Optional, e.g. Thanks for calling"></div>` : ""}
        <div class="page__actions"><button class="btn btn--sm" type="submit">${c ? "Save" : "Connect"}</button><a class="btn btn--plain btn--sm" href="#/store/${tab}">Cancel</a>${p.docsUrl ? `<a class="btn btn--plain btn--sm" href="${esc(p.docsUrl)}" target="_blank" rel="noopener">${icon("i-ext", 14)}Where to get keys</a>` : ""}</div>
      </form>` : `<div class="page__actions">${c ? `<button class="btn btn--quiet btn--sm" type="button" data-connect="${p.key}">Edit</button>${c.isDefault ? "" : `<button class="btn btn--plain btn--sm" type="button" data-default="${p.key}">Make default</button>`}<button class="btn btn--plain btn--sm" type="button" data-disconnect="${p.key}" data-name="${esc(p.name)}">Disconnect</button>` : `<button class="btn btn--sm" type="button" data-connect="${p.key}">Connect</button>`}</div>`}
      ${hookList.length ? `<div class="hooks">${hookList.map(([k, u]) => `<div><span class="muted">Webhook, ${esc(k)}</span><code>${esc(u)}</code><button class="icon-btn" type="button" data-copy="${esc(u)}" aria-label="Copy">${icon("i-copy", 14)}</button></div>`).join("")}</div>` : ""}
      ${tab === "payment" && c ? `<p class="muted provider__note">Shown to: ${esc((cfg.countries || p.countries).join(", "))}${cfg.chargeCurrency ? `, charged in ${esc(cfg.chargeCurrency)} at ${esc(cfg.rate)}` : ""}</p>` : ""}
      ${hooks ? "" : ""}
    </article>`;
  }
  async function saveProvider(e, tab) {
    e.preventDefault();
    const f = e.currentTarget, key = f.dataset.provider, d = new FormData(f);
    const credentials = {}, config = {};
    for (const [k, v] of d.entries()) { if (k.startsWith("_")) continue; credentials[k] = String(v).trim(); }
    if (d.has("_countries")) config.countries = String(d.get("_countries")).split(/[\s,]+/).filter(Boolean).map((c) => c.toUpperCase());
    if (d.has("_chargeCurrency") && d.get("_chargeCurrency")) { config.chargeCurrency = String(d.get("_chargeCurrency")).toUpperCase(); config.rate = Number(d.get("_rate")) || undefined; }
    if (d.has("_greeting")) config.greeting = String(d.get("_greeting")).trim();
    try {
      await (tab === "couriers" ? API.put(`/couriers/${key}`, { credentials }) : API.put(`/integrations/${tab}/${key}`, { credentials, config }));
      toast("Saved.");
      if (tab === "ads") API.post("/ads/sync", {}).then(() => toast("Ad numbers synced for the last 30 days.")).catch(() => {});
      location.hash = `#/store/${tab}`;
    } catch (err) { fail(err); }
  }

  /* =====================================================================
     PROFIT AND LOSS
     ===================================================================== */
  const iso = (d) => d.toISOString().slice(0, 10);
  function periodRange(key) {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    if (key === "last-month") return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
    if (key === "30d") return { from: iso(new Date(Date.now() - 29 * 86400000)), to: iso(now) };
    if (key === "90d") return { from: iso(new Date(Date.now() - 89 * 86400000)), to: iso(now) };
    return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(now) };
  }
  SCREENS.reports = async (r) => {
    const per = r.q.get("p") || "month";
    const { from, to } = per === "custom" ? { from: r.q.get("from"), to: r.q.get("to") } : periodRange(per);
    loading("Working out profit");
    let pl, months, exp;
    try { [pl, months, exp] = await Promise.all([API.get(`/reports/profit?from=${from}&to=${to}`), API.get("/reports/profit/monthly?months=6"), API.get(`/expenses?from=${from}&to=${to}`)]); }
    catch (e) { if (!stale("reports")) main().innerHTML = `<div class="page"><div class="empty"><h2>Profit and loss needs the admin role</h2><p>${esc(e.message)}</p></div></div>`; return; }
    if (stale("reports")) return;
    const c = pl.currency, M = (v) => money(v, c);
    const line = (label, v, opts = {}) => `<tr class="${opts.cls || ""}"><th scope="row">${label}${opts.hint ? `<span class="muted">${opts.hint}</span>` : ""}</th><td class="num fig">${opts.neg && v ? "−" : ""}${M(Math.abs(v))}</td></tr>`;
    const max = Math.max(1, ...months.map((x) => Math.max(x.revenuePaisa, Math.abs(x.netProfitPaisa))));
    const W = 560, H = 200, gap = (W - 40) / months.length, bw = Math.min(28, gap / 3);
    const y0 = H - 24 - (Math.min(0, ...months.map((x) => x.netProfitPaisa)) < 0 ? 40 : 0);
    const scale = (v) => (v / max) * (y0 - 12);
    const bars = months.map((x, i) => { const cx = 40 + i * gap + gap / 2; const rv = scale(x.revenuePaisa), nv = scale(x.netProfitPaisa);
      return `<rect class="bar-rev" x="${cx - bw - 1}" y="${y0 - rv}" width="${bw}" height="${rv}" rx="1"><title>Sales ${x.month}</title></rect><rect class="${x.netProfitPaisa < 0 ? "bar-loss" : "bar-profit"}" x="${cx + 1}" y="${nv >= 0 ? y0 - nv : y0}" width="${bw}" height="${Math.abs(nv)}" rx="1"><title>Net ${x.month}</title></rect><text x="${cx}" y="${H - 6}" text-anchor="middle">${new Date(x.month + "-01").toLocaleDateString("en-GB", { month: "short" })}</text>`; }).join("");
    const sourceName = { ONLINE: "Chat and social", POS: "Shop counter", STOREFRONT: "Website" };
    main().innerHTML = `<div class="page">
      ${head("Profit and loss", `${new Date(pl.from).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} to ${new Date(pl.to).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, from orders, counter sales, ad spend and expenses.`,
        `<fieldset class="groove"><legend>Period</legend>${[["month", "This month"], ["last-month", "Last month"], ["30d", "30 days"], ["90d", "90 days"]].map(([k, l]) => `<input type="radio" name="per" id="per-${k}" value="${k}" ${per === k ? "checked" : ""}><label for="per-${k}">${l}</label>`).join("")}</fieldset>`)}
      ${pl.itemsWithoutCost ? `<div class="alert" role="note">${icon("i-alert", 16)}<div><strong>${pl.itemsWithoutCost} items sold have no cost price</strong><p>Their profit shows as the full price. Set cost prices in Inventory.</p></div><a class="btn btn--quiet btn--sm" href="#/inventory">Open Inventory</a></div>` : ""}
      <div class="dash">
        <div>
          <div class="hero-fig ${pl.netProfitPaisa < 0 ? "is-loss" : ""}"><span class="hero-fig__value fig-display">${pl.netProfitPaisa < 0 ? "−" : ""}${M(Math.abs(pl.netProfitPaisa))}</span><p>net ${pl.netProfitPaisa < 0 ? "loss" : "profit"} after product cost, couriers, ads and running costs.</p><p class="note">${num(pl.orders)} sales · gross margin ${pct(pl.grossMarginPct)}</p></div>
          <table class="statement"><tbody>
            ${line("Sales", pl.revenuePaisa, { hint: pl.discountsPaisa ? `after ${esc(stripTags(M(pl.discountsPaisa)))} discounts` : "" })}
            ${line("Cost of goods sold", pl.cogsPaisa, { neg: true })}
            ${line("Gross profit", pl.grossProfitPaisa, { cls: "sub" })}
            ${line("Delivery charges collected", pl.deliveryIncomePaisa)}
            ${line("Courier fees", pl.courierFeesPaisa, { neg: true })}
            ${line("Returned parcels", pl.returns.courierFeesPaisa, { neg: true, hint: `${pl.returns.orders} returns` })}
            ${line("Ad spend", pl.adSpend.totalPaisa, { neg: true, hint: pl.adSpend.byPlatform.filter((a) => !a.counted).length ? "accounts in other currencies not counted" : "" })}
            ${line("Running costs", pl.expenses.totalPaisa, { neg: true })}
            ${line(pl.netProfitPaisa < 0 ? "Net loss" : "Net profit", pl.netProfitPaisa, { cls: "total", neg: pl.netProfitPaisa < 0 })}
          </tbody></table>
          ${pl.taxCollectedPaisa ? `<p class="muted" style="font-size:var(--text-xs)">VAT collected ${M(pl.taxCollectedPaisa)} is owed to the government and is not counted as sales.</p>` : ""}
        </div>
        <div class="report-col">
          <div class="chart"><h2>Last six months</h2><div class="legend"><span><i class="sw-rev"></i>Sales</span><span><i class="sw-profit"></i>Net profit</span></div>
            <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales and net profit per month"><line class="axis" x1="40" x2="${W}" y1="${y0}" y2="${y0}"/>${bars}</svg></div>
          <div><h2 class="h-sm">Where sales came from</h2><table class="table"><thead><tr><th>Channel</th><th class="num">Sales</th><th class="num">Orders</th><th class="num">Gross profit</th></tr></thead>
            <tbody>${pl.bySource.map((s) => `<tr><td>${sourceName[s.source] || s.source}</td><td class="num fig">${M(s.revenuePaisa)}</td><td class="num fig">${s.orders}</td><td class="num fig">${M(s.grossProfitPaisa)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">No sales in this period.</td></tr>`}</tbody></table></div>
          <div><h2 class="h-sm">Most profitable products</h2><table class="table"><thead><tr><th>Product</th><th class="num">Sold</th><th class="num">Profit</th></tr></thead>
            <tbody>${pl.topProducts.map((t) => `<tr><td>${esc(t.name)}</td><td class="num fig">${t.quantity}</td><td class="num fig">${M(t.profitPaisa)}</td></tr>`).join("")}</tbody></table></div>
        </div>
      </div>
      <section class="expenses"><div class="section-head"><h2 class="h-sm">Running costs</h2></div>
        <form class="exp-form" id="exp-form">
          <div class="field"><label for="ex-cat">Category</label><input id="ex-cat" class="input" list="ex-cats" required placeholder="Rent"><datalist id="ex-cats">${exp.categories.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
          <div class="field"><label for="ex-amt">Amount ৳</label><input id="ex-amt" class="input fig" inputmode="decimal" required></div>
          <div class="field"><label for="ex-date">Date</label><input id="ex-date" class="input" type="date" value="${iso(new Date())}"></div>
          <div class="field"><label for="ex-note">Note</label><input id="ex-note" class="input" placeholder="Optional"></div>
          <button class="btn btn--sm" type="submit">Add cost</button>
        </form>
        <table class="table"><tbody>${exp.items.map((x) => `<tr><td>${new Date(x.spentAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</td><td>${esc(x.category)}</td><td class="muted">${esc(x.note || "")}</td><td class="num fig">${tk(x.amountPaisa)}</td><td class="num"><button class="icon-btn" type="button" data-del-exp="${x.id}" aria-label="Delete">${icon("i-trash", 16)}</button></td></tr>`).join("") || `<tr><td class="muted">No running costs in this period. Add rent, salaries, packaging and bills so net profit is real.</td></tr>`}</tbody></table>
      </section></div>`;
    $$('input[name="per"]').forEach((x) => x.addEventListener("change", () => { location.hash = `#/reports?p=${x.value}`; }));
    $("#exp-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await API.post("/expenses", { category: $("#ex-cat").value.trim(), amount: Number($("#ex-amt").value), spentAt: $("#ex-date").value || undefined, note: $("#ex-note").value.trim() || undefined }); toast("Cost added."); SCREENS.reports(U().parse()); } catch (err) { fail(err); }
    });
    $$("[data-del-exp]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Delete this cost?")) return; try { await API.del(`/expenses/${b.dataset.delExp}`); SCREENS.reports(U().parse()); } catch (err) { fail(err); } }));
  };
  const stripTags = (h) => h.replace(/<[^>]+>/g, "");

  /* =====================================================================
     ADS MANAGER
     ===================================================================== */
  const PLATFORM = { meta: "Meta", tiktok: "TikTok", google: "Google" };
  SCREENS.ads = async (r) => {
    const month = r.q.get("m") || iso(new Date()).slice(0, 7);
    loading("Loading ad results");
    let s;
    try { s = await API.get(`/ads/summary?month=${month}`); } catch (e) { fail(e); return; }
    if (stale("ads")) return;
    const shift = (k) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return iso(d).slice(0, 7); };
    const label = new Date(month + "-01").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const c = s.currency, M = (v, cur = c) => money(v, cur);
    if (!s.accounts.length) {
      main().innerHTML = `<div class="page">${head("Ads manager", "Monthly spend and results from Meta, TikTok and Google, side by side.")}<div class="empty"><h2>Connect an ad account</h2><p>Link your Meta, TikTok or Google ads account to see what you spend each month and what it brings back.</p><a class="btn btn--sm" href="#/store/ads">Connect ad accounts</a></div></div>`;
      return;
    }
    // Daily spend, stacked by platform.
    const plats = s.platforms.map((p) => p.provider);
    const days = s.days, maxDay = Math.max(1, ...days.map((d) => plats.reduce((n, p) => n + (d[p] || 0), 0)));
    const W = 620, H = 180, bw = Math.max(3, (W - 50) / Math.max(days.length, 28) - 3);
    const bars = days.map((d, i) => { let y = H - 22; return plats.map((p) => { const h = ((d[p] || 0) / maxDay) * (H - 40); y -= h; return `<rect class="ad-${p}" x="${44 + i * (bw + 3)}" y="${y}" width="${bw}" height="${h}"><title>${d.day} ${PLATFORM[p] || p}</title></rect>`; }).join("") + (i % 5 === 0 ? `<text x="${44 + i * (bw + 3) + bw / 2}" y="${H - 6}" text-anchor="middle">${+d.day.slice(8)}</text>` : ""); }).join("");
    // 12-month trend table.
    const tMonths = [...new Set(s.trend.map((t) => t.month))];
    main().innerHTML = `<div class="page">
      ${head("Ads manager", `Spend and results for ${label}, read from your ad accounts.`, `<div class="month-nav"><a class="icon-btn" href="#/ads?m=${shift(-1)}" aria-label="Previous month">${icon("i-back", 18)}</a><strong>${label}</strong><a class="icon-btn flip" href="#/ads?m=${shift(1)}" aria-label="Next month">${icon("i-back", 18)}</a></div><button class="btn btn--quiet btn--sm" type="button" data-sync>Sync now</button><a class="btn btn--plain btn--sm" href="#/store/ads">Accounts</a>`)}
      <div class="ad-cards">
        <div class="ad-card ad-card--total"><span class="muted">All platforms</span><strong class="fig">${M(s.total.spendMinor)}</strong><dl><dt>Results</dt><dd class="fig">${num(s.total.conversions)}</dd><dt>Cost per result</dt><dd class="fig">${M(s.total.costPerResultMinor)}</dd><dt>Platform ROAS</dt><dd class="fig">${s.total.roas}x</dd><dt>Your sales this month</dt><dd class="fig">${tk(s.shopSales.revenuePaisa)}</dd><dt>Sales ÷ ad spend</dt><dd class="fig">${s.shopSales.blendedRoas}x</dd></dl></div>
        ${s.platforms.map((p) => `<div class="ad-card"><span class="muted"><i class="sw ad-${p.provider}"></i>${esc(p.name)}</span><strong class="fig">${M(p.spendMinor, p.currency)}</strong><dl><dt>Impressions</dt><dd class="fig">${num(p.impressions)}</dd><dt>Clicks</dt><dd class="fig">${num(p.clicks)} <span class="muted">(${p.ctrPct}%)</span></dd><dt>Cost per click</dt><dd class="fig">${M(p.cpcMinor, p.currency)}</dd><dt>Results</dt><dd class="fig">${num(p.conversions)}</dd><dt>Cost per result</dt><dd class="fig">${M(p.costPerResultMinor, p.currency)}</dd><dt>ROAS</dt><dd class="fig">${p.roas}x</dd></dl></div>`).join("")}
      </div>
      ${s.accounts.some((a) => a.lastError) ? `<div class="alert" role="alert">${icon("i-alert", 16)}<div><strong>A sync failed</strong><p>${s.accounts.filter((a) => a.lastError).map((a) => `${esc(PLATFORM[a.provider] || a.provider)}: ${esc(a.lastError)}`).join("<br>")}</p></div></div>` : ""}
      <div class="chart"><h2>Spend per day</h2><div class="legend">${plats.map((p) => `<span><i class="sw ad-${p}"></i>${PLATFORM[p] || p}</span>`).join("")}</div>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ad spend per day by platform">${bars}</svg></div>
      <div><h2 class="h-sm">Campaigns</h2><div class="table-wrap"><table class="table"><thead><tr><th>Campaign</th><th class="num">Spend</th><th class="num hide-sm">Clicks</th><th class="num">Results</th><th class="num">Cost per result</th><th class="num">ROAS</th></tr></thead>
        <tbody>${s.campaigns.map((x) => `<tr><td>${esc(x.name)}<br><span class="muted">${PLATFORM[x.provider] || x.provider}</span></td><td class="num fig">${M(x.spendMinor, x.currency)}</td><td class="num fig hide-sm">${num(x.clicks)}</td><td class="num fig">${num(x.conversions)}</td><td class="num fig">${M(x.costPerResultMinor, x.currency)}</td><td class="num fig">${x.roas}x</td></tr>`).join("") || `<tr><td colspan="6" class="muted">No campaign ran this month.</td></tr>`}</tbody></table></div></div>
      <div><h2 class="h-sm">Month by month</h2><div class="table-wrap"><table class="table"><thead><tr><th>Month</th>${plats.map((p) => `<th class="num">${PLATFORM[p] || p}</th>`).join("")}<th class="num">Total</th><th class="num">Results</th></tr></thead>
        <tbody>${tMonths.reverse().map((mo) => { const rows = s.trend.filter((t) => t.month === mo); const tot = rows.filter((t) => t.currency === c).reduce((n, t) => n + t.spendMinor, 0); return `<tr data-href="#/ads?m=${mo}"><td><a href="#/ads?m=${mo}">${new Date(mo + "-01").toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</a></td>${plats.map((p) => { const x = rows.find((t) => t.provider === p); return `<td class="num fig">${x ? M(x.spendMinor, x.currency) : "–"}</td>`; }).join("")}<td class="num fig">${M(tot)}</td><td class="num fig">${num(rows.reduce((n, t) => n + t.conversions, 0))}</td></tr>`; }).join("")}</tbody></table></div></div>
    </div>`;
    $$("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
    $("[data-sync]").addEventListener("click", async (e) => {
      const b = e.currentTarget; b.disabled = true; b.setAttribute("aria-busy", "true");
      try { const r2 = await API.post("/ads/sync", {}); const bad = r2.results.filter((x) => x.error); toast(bad.length ? `Synced, but ${bad.map((x) => PLATFORM[x.provider]).join(", ")} failed.` : "Synced the last 30 days."); SCREENS.ads(U().parse()); }
      catch (err) { b.disabled = false; b.removeAttribute("aria-busy"); fail(err); }
    });
  };

  /* =====================================================================
     CALL CENTER: softphone, incoming call banner, call log
     ===================================================================== */
  const phone = { setup: null, device: null, twIncoming: null, ringing: null, active: null, timer: null, ringTone: null };
  const meId = () => { try { return JSON.parse(atob(localStorage.getItem("dk_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub; } catch { return null; } };

  async function ensurePhone(force) {
    if (phone.setup && !force) return phone.setup;
    phone.setup = await API.get("/calls/setup");
    const s = phone.setup;
    if (s.connected && s.softphone === "twilio" && s.token && !phone.device) {
      await new Promise((res, rej) => { if (window.Twilio && window.Twilio.Device) return res(); const sc = document.createElement("script"); sc.src = s.sdkUrl; sc.onload = res; sc.onerror = () => rej(new Error("Could not load the Twilio softphone")); document.head.appendChild(sc); });
      const dev = new window.Twilio.Device(s.token, { closeProtection: true });
      dev.on("incoming", (c) => { phone.twIncoming = c; c.on("cancel", () => { phone.twIncoming = null; }); c.on("disconnect", () => { phone.twIncoming = null; }); });
      dev.on("tokenWillExpire", async () => { try { dev.updateToken((await API.get("/calls/setup")).token); } catch {} });
      dev.on("error", (e) => toast(`Phone: ${e.message}`));
      await dev.register();
      phone.device = dev;
    }
    return s;
  }
  setTimeout(() => { if (API.token) ensurePhone().catch(() => {}); }, 1500);

  function ring(on) {
    try {
      if (!on) { clearInterval(phone.ringTone); phone.ringTone = null; return; }
      if (phone.ringTone) return;
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 660; g.gain.value = 0.05; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.35); };
      beep(); phone.ringTone = setInterval(beep, 1400);
    } catch {}
  }

  function drawPhoneUi() {
    let box = $("#phone-ui");
    if (!box) { box = document.createElement("div"); box.id = "phone-ui"; document.body.appendChild(box); }
    const r = phone.ringing, a = phone.active;
    const demo = phone.setup && phone.setup.softphone === "demo";
    box.innerHTML = `${r ? `<section class="ringing" role="alertdialog" aria-label="Incoming call">
        <div class="ringing__pulse">${icon("i-phone", 20)}</div>
        <div class="ringing__who"><span class="muted">Incoming call</span><strong>${esc(r.contact ? r.contact.name : r.from)}</strong><span class="fig">${esc(r.from)}</span>
          ${r.contact ? `<span class="muted">Spent ${tk(r.contact.lifetimePaisa)}${r.recentOrders && r.recentOrders.length ? `, last order #${r.recentOrders[0].number}` : ""}</span>` : `<span class="muted">New number</span>`}</div>
        <div class="ringing__act"><button class="btn btn--sm ok" type="button" data-answer>Answer</button><button class="btn btn--quiet btn--sm" type="button" data-decline>Decline</button></div>
      </section>` : ""}
      ${a ? `<section class="oncall" aria-label="Call in progress"><span class="oncall__dot ${a.status === "IN_PROGRESS" ? "live" : ""}"></span>
        <div class="oncall__who"><strong>${esc(a.name || a.number)}</strong><span class="muted fig">${a.status === "IN_PROGRESS" ? `<span id="call-clock">0:00</span>` : a.dir === "OUT" ? "Calling…" : "Connecting…"}${demo ? " · demo line" : ""}</span></div>
        ${demo ? "" : `<button class="btn btn--quiet btn--sm" type="button" data-mute>${a.muted ? "Unmute" : "Mute"}</button>`}
        <a class="btn btn--quiet btn--sm" href="#/calls/${a.id}">Notes</a><button class="btn btn--sm hang" type="button" data-hang>Hang up</button></section>` : ""}`;
    $("[data-answer]", box)?.addEventListener("click", answer);
    $("[data-decline]", box)?.addEventListener("click", decline);
    $("[data-hang]", box)?.addEventListener("click", hangUp);
    $("[data-mute]", box)?.addEventListener("click", () => { if (a && a.tw) { a.muted = !a.muted; a.tw.mute(a.muted); drawPhoneUi(); } });
  }
  function tick() {
    clearInterval(phone.timer);
    phone.timer = setInterval(() => { const a = phone.active, el = $("#call-clock"); if (!a || !el || !a.answeredAt) return; const s = Math.floor((Date.now() - a.answeredAt) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 500);
  }
  async function answer() {
    const r = phone.ringing; if (!r) return;
    ring(false);
    try {
      phone.active = { id: r.id, name: r.contact && r.contact.name, number: r.from, dir: "IN", status: "IN_PROGRESS", answeredAt: Date.now() };
      if (phone.twIncoming) { const c = phone.twIncoming; c.accept(); phone.active.tw = c; c.on("disconnect", () => endActive(true)); }
      phone.ringing = null; drawPhoneUi(); tick();
      await API.patch(`/calls/${r.id}`, { status: "IN_PROGRESS" });
      location.hash = `#/calls/${r.id}`;
    } catch (e) { fail(e); }
  }
  function decline() {
    const r = phone.ringing; if (!r) return;
    ring(false); phone.twIncoming?.reject(); phone.ringing = null; drawPhoneUi();
    API.patch(`/calls/${r.id}`, { status: "MISSED" }).catch(() => {});
  }
  async function hangUp() {
    const a = phone.active; if (!a) return;
    a.tw?.disconnect();
    await endActive(false);
  }
  async function endActive(fromProvider) {
    const a = phone.active; if (!a) return;
    phone.active = null; clearInterval(phone.timer); drawPhoneUi();
    // Twilio reports the end itself through the status webhook; the demo line needs us to say so.
    if (!fromProvider || !phone.setup || phone.setup.softphone !== "twilio") await API.patch(`/calls/${a.id}`, { status: "COMPLETED" }).catch(() => {});
    if (U().parse().mod === "calls") SCREENS.calls(U().parse(), true);
  }
  function connected(id) {
    if (!phone.active || phone.active.id !== id) return;
    phone.active.status = "IN_PROGRESS"; phone.active.answeredAt = Date.now(); drawPhoneUi(); tick();
    API.patch(`/calls/${id}`, { status: "IN_PROGRESS" }).catch(() => {});
  }

  /** Click to call from anywhere: a chat, an order, the call log. */
  SCREENS.dial = async (number, contactId, name) => {
    try {
      const s = await ensurePhone();
      if (!s.connected) { toast("Connect a phone line first."); location.hash = "#/store/telephony"; return; }
      if (phone.active) { toast("Finish the current call first."); return; }
      const call = await API.post("/calls", { to: number, contactId: contactId || undefined });
      phone.active = { id: call.id, name: name || (call.contact && call.contact.name), number, dir: "OUT", status: "RINGING" };
      drawPhoneUi();
      if (s.softphone === "twilio" && phone.device) {
        const tw = await phone.device.connect({ params: { To: number, CallRef: call.id } });
        phone.active.tw = tw;
        tw.on("accept", () => connected(call.id));
        tw.on("disconnect", () => endActive(true));
        tw.on("cancel", () => endActive(true));
      } else {
        // Demo line: pretend the customer picks up.
        setTimeout(() => connected(call.id), 1800);
      }
    } catch (e) { fail(e); }
  };

  const refreshCalls = debounce(() => { if (U().parse().mod === "calls") SCREENS.calls(U().parse(), true); }, 600);
  window.__onCall = (kind, c) => {
    if (kind === "incoming" && c.direction === "IN" && c.status === "RINGING" && !phone.active) { phone.ringing = c; ring(true); drawPhoneUi(); }
    if (kind === "updated") {
      if (phone.ringing && phone.ringing.id === c.id && c.status !== "RINGING") {
        ring(false); phone.ringing = null; drawPhoneUi();
        if (c.status === "IN_PROGRESS" && c.agentId && c.agentId !== meId()) toast(`${c.contact ? c.contact.name : c.from} was answered by a teammate.`);
      }
      if (phone.active && phone.active.id === c.id && ["COMPLETED", "MISSED", "BUSY", "NO_ANSWER", "FAILED"].includes(c.status)) { phone.active = null; clearInterval(phone.timer); drawPhoneUi(); }
    }
    refreshCalls();
  };

  const CALL_STATUS = { RINGING: "Ringing", IN_PROGRESS: "On call", COMPLETED: "Answered", MISSED: "Missed", BUSY: "Busy", NO_ANSWER: "No answer", FAILED: "Failed" };
  const BAD = ["MISSED", "NO_ANSWER", "BUSY", "FAILED"];
  const OUTCOMES = ["Order placed", "Confirmed", "Follow up", "Call back", "Support", "Not interested", "Wrong number"];
  const initials = (n) => esc(String(n || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase());

  SCREENS.calls = async (r, quiet) => {
    const f = r.q.get("f") || "all";
    if (!quiet) loading("Loading calls");
    let data, setup, detail = null;
    try {
      [data, setup] = await Promise.all([API.get(`/calls?f=${f}`), ensurePhone(true).catch(() => ({ connected: false }))]);
      if (r.id) detail = await API.get(`/calls/${r.id}`);
    } catch (e) { fail(e); return; }
    if (stale("calls")) return;
    const keepNote = quiet && $("#call-note") ? { note: $("#call-note").value, out: $("#call-out").value } : null;
    const missed24 = BAD.reduce((n, k) => n + (data.last24h[k] || 0), 0);
    const tabs = [["all", "All"], ["missed", "Missed"], ["in", "Incoming"], ["out", "Outgoing"]];
    const qs = (k) => (k === "all" ? "" : "?f=" + k);
    main().innerHTML = `<div class="page">
      ${head("Call center", setup.connected ? `Calls to ${esc(setup.number || "your line")} ring here in the browser. ${missed24 ? `<strong>${missed24} missed in the last 24 hours.</strong>` : "No missed calls in the last 24 hours."}` : "Customer calls ring in this browser, with who is calling and what they bought.",
        setup.connected ? `${setup.softphone === "demo" ? `<button class="btn btn--quiet btn--sm" type="button" data-sim>Simulate an incoming call</button>` : ""}<a class="btn btn--plain btn--sm" href="#/store/telephony">Phone line</a>` : `<a class="btn btn--sm" href="#/store/telephony">Connect a phone line</a>`)}
      <div class="orders">
        <div>
          <form class="dialer" id="dialer"><label class="visually-hidden" for="dial-n">Number to call</label>${icon("i-phone", 16)}<input id="dial-n" class="input fig" inputmode="tel" placeholder="Type a number to call" autocomplete="off"><button class="btn btn--sm" type="submit" ${setup.connected ? "" : "disabled"}>Call</button></form>
          <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<a class="tab" role="tab" href="#/calls${r.id ? "/" + r.id : ""}${qs(k)}" aria-selected="${f === k}">${l}<span class="fig">${data.counts[k] || 0}</span></a>`).join("")}</div>
          <div class="table-wrap">${data.items.length ? `<table class="table"><thead><tr><th>Who</th><th>Status</th><th class="hide-sm">Agent</th><th>When</th><th class="num">Length</th></tr></thead>
            <tbody>${data.items.map((c) => `<tr data-href="#/calls/${c.id}${qs(f)}" ${detail && detail.id === c.id ? 'aria-selected="true"' : ""}>
              <td><span class="dir dir--${c.direction.toLowerCase()}" title="${c.direction === "IN" ? "Incoming" : "Outgoing"}">${c.direction === "IN" ? "↙" : "↗"}</span><a href="#/calls/${c.id}${qs(f)}">${esc(c.contact ? c.contact.name : c.direction === "IN" ? c.from : c.to)}</a><br><span class="muted fig">${esc(c.direction === "IN" ? c.from : c.to)}</span>${c.outcome ? ` <span class="chip">${esc(c.outcome)}</span>` : ""}</td>
              <td><span class="chip ${BAD.includes(c.status) ? "chip--warn" : c.status === "IN_PROGRESS" ? "chip--ink" : ""}">${CALL_STATUS[c.status]}</span></td>
              <td class="hide-sm muted">${esc(c.agentName || "–")}</td><td class="muted">${when(c.startedAt)}</td><td class="num fig">${c.durationSec ? dur(c.durationSec) : "–"}</td></tr>`).join("")}</tbody></table>`
            : `<div class="empty"><h2>No calls here</h2><p>${setup.connected ? "Calls you make and get show up here with notes and outcomes." : "Connect a phone line to start taking calls in the browser."}</p></div>`}</div>
        </div>
        <aside class="desk-panel" aria-label="Call details">${detail ? callPanel(detail) : `<div class="empty"><h2>Every call, with context</h2><p>When a customer rings, their name, past orders and chats pop up before you answer. Pick a call to add notes or call back.</p></div>
          <dl class="facts"><dt>Answered, last 24 h</dt><dd class="fig">${data.last24h.COMPLETED || 0}</dd><dt>Missed, last 24 h</dt><dd class="fig">${missed24}</dd></dl>`}</aside>
      </div></div>`;
    $$("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
    $("#dialer").addEventListener("submit", (e) => { e.preventDefault(); const n = $("#dial-n").value.trim(); if (n.replace(/\D/g, "").length < 5) { toast("Type a full phone number."); return; } SCREENS.dial(n); });
    $("[data-sim]")?.addEventListener("click", () => API.post("/calls/simulate-incoming", {}).catch(fail));
    if (detail) {
      if (keepNote) { $("#call-note").value = keepNote.note; $("#call-out").value = keepNote.out; }
      bindCallPanel(detail);
    }
  };
  function callPanel(c) {
    const other = c.direction === "IN" ? c.from : c.to;
    return `<div class="call-panel">
      <div class="who"><span class="avatar avatar--lg" aria-hidden="true">${initials(c.contact ? c.contact.name : "?")}</span><div><h2>${esc(c.contact ? c.contact.name : other)}</h2><p class="muted fig">${esc(other)}</p></div></div>
      <dl class="facts"><dt>Call</dt><dd>${c.direction === "IN" ? "Incoming" : "Outgoing"}, ${CALL_STATUS[c.status].toLowerCase()}</dd><dt>When</dt><dd>${when(c.startedAt)}</dd><dt>Length</dt><dd class="fig">${c.durationSec ? dur(c.durationSec) : "–"}</dd>
        ${c.contact ? `<dt>Spent with you</dt><dd class="fig">${tk(c.contact.lifetimePaisa)}</dd>${c.contact.address ? `<dt>Address</dt><dd>${esc(c.contact.address)}</dd>` : ""}` : ""}</dl>
      ${c.recordingUrl ? `<audio controls preload="none" src="${esc(c.recordingUrl)}"></audio>` : ""}
      ${c.recentOrders && c.recentOrders.length ? `<div><h3 class="h-xs">Recent orders</h3><ul class="mini-list">${c.recentOrders.map((o) => `<li><a href="#/orders/${o.number}">#${o.number}</a><span class="chip">${esc(o.status.replace(/_/g, " ").toLowerCase())}</span><span class="fig">${tk(o.totalPaisa)}</span></li>`).join("")}</ul></div>` : ""}
      <div class="field"><label for="call-out">Outcome</label><select id="call-out" class="select"><option value="">Not set</option>${OUTCOMES.map((o) => `<option ${c.outcome === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>
      <div class="field"><label for="call-note">Notes</label><textarea id="call-note" class="textarea" rows="3" placeholder="What did they want?">${esc(c.note || "")}</textarea></div>
      <div class="page__actions"><button class="btn btn--sm" type="button" data-save-call>Save notes</button><button class="btn btn--quiet btn--sm" type="button" data-callback>${icon("i-phone", 14)}${c.status === "COMPLETED" ? "Call again" : "Call back"}</button>
        ${c.conversationId ? `<a class="btn btn--plain btn--sm" href="#/messages/${c.conversationId}">Open the chat</a>` : ""}<a class="btn btn--plain btn--sm" href="#/pos">Counter sale</a></div>
      ${c.history && c.history.length ? `<div><h3 class="h-xs">Earlier calls</h3><ul class="mini-list">${c.history.map((h) => `<li><a href="#/calls/${h.id}">${when(h.startedAt)}</a><span class="chip">${CALL_STATUS[h.status]}</span><span class="muted">${esc(h.outcome || "")}</span></li>`).join("")}</ul></div>` : ""}
    </div>`;
  }
  function bindCallPanel(c) {
    $("[data-save-call]").addEventListener("click", async () => { try { await API.patch(`/calls/${c.id}`, { note: $("#call-note").value.trim() || null, outcome: $("#call-out").value || null }); toast("Notes saved."); } catch (e) { fail(e); } });
    $("[data-callback]").addEventListener("click", () => SCREENS.dial(c.direction === "IN" ? c.from : c.to, c.contact && c.contact.id, c.contact && c.contact.name));
  }

  /* =====================================================================
     WEBSITE BUILDER
     ===================================================================== */
  const wb = { site: null, defs: null, templates: [], pageId: null, blocks: [], sel: null, device: "desktop", tab: "blocks", saving: "saved", dragType: null, dragIndex: null };
  const newId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const defOf = (t) => wb.defs.find((d) => d.type === t);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const page = () => wb.site.pages.find((x) => x.id === wb.pageId);

  SCREENS.website = async () => {
    loading("Loading your website");
    try {
      const [sites, defs] = await Promise.all([API.get("/sites"), API.get("/sites/blocks")]);
      wb.defs = defs.blocks; wb.templates = defs.templates; wb.styleFields = defs.styleFields || []; wb.pageTemplates = defs.pageTemplates || []; wb.site = sites[0] || null;
    } catch (e) { fail(e); return; }
    if (stale("website")) return;
    if (!wb.site) return drawTemplates();
    if (!wb.site.pages.some((p) => p.id === wb.pageId)) wb.pageId = (wb.site.pages.find((p) => p.path === "/") || wb.site.pages[0]).id;
    loadPage();
    drawBuilder();
    API.get(`/sites/${wb.site.id}/stats?days=30`).then((k) => { wb.stats = k; if (!wb.sel && $(".builder") && !stale("website")) drawBuilder(); }).catch(() => {});
  };
  function drawTemplates() {
    main().innerHTML = `<div class="page">${head("Website", "Build your own shop website: drag blocks, change the words and colours, and publish. Products, prices and stock come from Inventory, and orders land in Orders.")}
      <h2 class="h-sm">Pick a starting design</h2>
      <div class="templates">${wb.templates.map((t) => `<button class="template" type="button" data-tpl="${t.key}" style="--tp:${t.theme.primary};--tb:${t.theme.background};--tt:${t.theme.text};--tr:${Math.min(t.theme.radius, 14)}px">
        <span class="template__shot" aria-hidden="true"><i></i><b></b><span><em></em><em></em><em></em></span></span><strong>${esc(t.name)}</strong><span class="muted">${esc(t.description)}</span></button>`).join("")}</div></div>`;
    $$("[data-tpl]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { wb.site = await API.post("/sites", { template: b.dataset.tpl }); wb.pageId = wb.site.pages[0].id; toast("Your website is ready to edit."); loadPage(); drawBuilder(); } catch (e) { b.disabled = false; fail(e); }
    }));
  }
  function loadPage() { wb.blocks = clone(page().blocks || []); wb.sel = null; wb.hist = []; wb.fut = []; }
  // Undo / redo: a snapshot of the block list before each change.
  const snap = () => { (wb.hist = wb.hist || []).push(JSON.stringify(wb.blocks)); if (wb.hist.length > 60) wb.hist.shift(); wb.fut = []; const u = $("[data-undo]"), r = $("[data-redo]"); if (u) u.disabled = false; if (r) r.disabled = true; };
  function undoRedo(dir) {
    const from = dir < 0 ? wb.hist : wb.fut, to = dir < 0 ? wb.fut : wb.hist;
    if (!from || !from.length) return;
    to.push(JSON.stringify(wb.blocks)); wb.blocks = JSON.parse(from.pop());
    if (!wb.blocks.some((b) => b.id === wb.sel)) wb.sel = null;
    setStatus("saving"); savePage(); drawBuilder(); toast(dir < 0 ? "Undone." : "Redone.");
  }
  addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || !$(".builder")) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    e.preventDefault(); undoRedo(e.shiftKey ? 1 : -1);
  });

  const statusText = () => (wb.saving === "saving" ? "Saving…" : wb.saving === "error" ? "Not saved" : "Draft saved");
  const publishText = () => (wb.site.publishedAt ? (wb.site.unpublishedChanges ? "Publish changes" : "Published") : "Publish");

  function drawBuilder() {
    const s = wb.site;
    main().innerHTML = `<div class="builder" data-device="${wb.device}">
      <header class="builder__bar">
        <div class="builder__site"><strong>${esc(s.name)}</strong>${s.publishedAt ? `<a class="muted" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url.replace(/^https?:\/\//, ""))} ${icon("i-ext", 12)}</a>` : `<span class="muted">Not published yet</span>`}</div>
        <label class="visually-hidden" for="wb-page">Page</label>
        <select id="wb-page" class="select">${s.pages.map((x) => `<option value="${x.id}" ${x.id === wb.pageId ? "selected" : ""}>${esc(x.title)} (${esc(x.path)})</option>`).join("")}</select>
        <button class="btn btn--plain btn--sm" type="button" data-add-page>${icon("i-plus", 14)}Page</button>
        ${window.DK && window.DK.designImport ? `<button class="btn btn--plain btn--sm" type="button" data-design-import title="Make this page from a Dribbble shot, a website or a screenshot">${icon("i-globe", 14)}Import a design</button>` : ""}
        <span class="builder__spacer"></span>
        <button class="icon-btn" type="button" data-undo aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" ${(wb.hist || []).length ? "" : "disabled"}>${icon("i-undo", 16)}</button><button class="icon-btn" type="button" data-redo aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)" ${(wb.fut || []).length ? "" : "disabled"}>${icon("i-redo", 16)}</button>
        <div class="seg" role="group" aria-label="Preview size"><button type="button" data-dev="desktop" aria-pressed="${wb.device === "desktop"}">Computer</button><button type="button" data-dev="mobile" aria-pressed="${wb.device === "mobile"}">Phone</button></div>
        <span class="builder__status" id="wb-status" role="status">${statusText()}</span>
        <button class="btn btn--sm" type="button" data-publish>${publishText()}</button>
      </header>
      <aside class="builder__left">
        <div class="tabs" role="tablist"><button class="tab" role="tab" type="button" data-tab="blocks" aria-selected="${wb.tab === "blocks"}">Add blocks</button><button class="tab" role="tab" type="button" data-tab="layers" aria-selected="${wb.tab === "layers"}">On this page<span class="fig">${wb.blocks.length}</span></button></div>
        <div class="builder__scroll">${wb.tab === "blocks" ? libraryHtml() : layersHtml()}</div>
      </aside>
      <section class="builder__canvas" aria-label="Preview">
        <div class="builder__frame"><iframe id="wb-frame" title="Website preview"></iframe><div class="builder__drop" id="wb-drop"><span>Drop to add ${wb.sel ? "below the selected block" : "to the page"}</span></div></div>
      </section>
      <aside class="builder__right">${wb.sel && wb.blocks.some((b) => b.id === wb.sel) ? fieldsHtml() : siteSettingsHtml()}</aside>
    </div>`;
    bindBuilder();
    preview();
  }

  function libraryHtml() {
    const groups = ["Layout", "Content", "Shop", "Media"];
    return `<p class="muted builder__hint">Drag a block onto the preview or into the list, or click it to add it ${wb.sel ? "below the selected one" : "at the end"}.</p>` + groups.map((g) => `<h3 class="h-xs">${g}</h3><div class="lib">${wb.defs.filter((d) => d.group === g).map((d) => `<button class="lib__item" type="button" draggable="true" data-lib="${d.type}"><strong>${esc(d.label)}</strong><span>${esc(d.description)}</span></button>`).join("")}</div>`).join("");
  }
  function layersHtml() {
    if (!wb.blocks.length) return `<p class="muted builder__hint">This page is empty. Add blocks from the first tab.</p>`;
    return `<p class="muted builder__hint">Drag to reorder. Click a block here or in the preview to edit it.</p><ol class="layers" id="wb-layers">${wb.blocks.map((b, i) => {
      const d = defOf(b.type); const sub = b.props.heading || b.props.text || b.props.logoText || b.props.sku || "";
      return `<li class="layer ${wb.sel === b.id ? "is-sel" : ""}" draggable="true" data-layer="${i}">
        <span class="layer__grip" aria-hidden="true">${icon("i-drag", 14)}</span><button class="layer__name" type="button" data-select="${b.id}"><strong>${esc(d ? d.label : b.type)}</strong>${sub ? `<span>${esc(String(sub).slice(0, 40))}</span>` : ""}</button>
        <span class="layer__tools"><button class="icon-btn" type="button" data-move="${i}" data-dir="-1" aria-label="Move up" ${i === 0 ? "disabled" : ""}>${icon("i-up", 14)}</button><button class="icon-btn" type="button" data-move="${i}" data-dir="1" aria-label="Move down" ${i === wb.blocks.length - 1 ? "disabled" : ""}>${icon("i-down", 14)}</button></span></li>`;
    }).join("")}</ol>`;
  }
  function fieldsHtml() {
    const b = wb.blocks.find((x) => x.id === wb.sel), d = defOf(b.type);
    return `<div class="panel-head"><div><span class="muted">Block</span><h2>${esc(d.label)}</h2></div><button class="btn btn--plain btn--sm" type="button" data-deselect>Done</button></div>
      <p class="muted builder__hint">${esc(d.description)}</p>
      <form class="block-form" id="wb-fields" onsubmit="return false">${d.fields.map((f) => fieldInput(f, b.props[f.key])).join("")}
        ${wb.styleFields.length ? `<details class="style-box" ${wb.styleOpen ? "open" : ""}><summary>Style: background, spacing, screens</summary>${wb.styleFields.map((f) => fieldInput(f, b.props[f.key] ?? (f.options ? f.options[0] : ""))).join("")}</details>` : ""}</form>
      <div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-dup>${icon("i-copy", 14)}Duplicate</button><button class="btn btn--plain btn--sm danger" type="button" data-del>${icon("i-trash", 14)}Remove</button></div>`;
  }
  function fieldInput(f, v) {
    const id = `wf-${f.key}`, val = v ?? "";
    const help = f.help ? `<span class="field__help">${esc(f.help)}</span>` : f.type === "lines" ? `<span class="field__help">One per line. Separate parts with a | sign.</span>` : "";
    const label = `<label for="${id}">${esc(f.label)}</label>`;
    switch (f.type) {
      case "toggle": return `<label class="check"><input type="checkbox" data-f="${f.key}" ${v ? "checked" : ""}>${esc(f.label)}</label>`;
      case "select": return `<div class="field">${label}<select class="select" id="${id}" data-f="${f.key}">${(f.options || []).map((o) => `<option ${String(val) === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>${help}</div>`;
      case "textarea": case "lines": return `<div class="field">${label}<textarea class="textarea" id="${id}" data-f="${f.key}" rows="${f.type === "lines" ? 5 : 3}">${esc(val)}</textarea>${help}</div>`;
      case "image": return `<div class="field">${label}<input class="input" id="${id}" data-f="${f.key}" value="${esc(val)}" placeholder="https://… link to a picture">${val ? `<img class="thumb" src="${esc(val)}" alt="">` : ""}${help}</div>`;
      case "number": return `<div class="field">${label}<input class="input fig" id="${id}" type="number" min="1" max="60" data-f="${f.key}" value="${esc(val)}">${help}</div>`;
      case "color": return `<div class="field">${label}<input id="${id}" type="color" data-f="${f.key}" value="${esc(val || "#000000")}">${help}</div>`;
      default: return `<div class="field">${label}<input class="input" id="${id}" data-f="${f.key}" value="${esc(val)}" ${f.type === "link" ? 'placeholder="/page, #section or https://…"' : ""}>${help}</div>`;
    }
  }
  function siteSettingsHtml() {
    const s = wb.site, t = s.theme, p = page(), st = s.settings || {}, k = wb.stats;
    return `${k ? `<div class="panel-head"><div><span class="muted">Last 30 days</span><h2>Visitors</h2></div></div>
      <div class="site-stats"><div><span class="fig">${k.views.toLocaleString("en-IN")}</span><span class="muted">views</span></div><div><span class="fig">${k.orders}</span><span class="muted">orders</span></div><div><span class="fig">${k.leads}</span><span class="muted">leads</span></div><div><span class="fig">${(k.conversion * 100).toFixed(1)}%</span><span class="muted">buy rate</span></div></div>
      <div class="spark" aria-hidden="true">${(() => { const mx = Math.max(1, ...k.days.map((d) => d.views)); return k.days.map((d) => `<i style="height:${Math.max(4, (d.views / mx) * 100)}%" title="${d.day}: ${d.views}"></i>`).join(""); })()}</div>
      ${k.pages.length ? `<ul class="mini-list">${k.pages.slice(0, 4).map((x) => `<li><span class="fig">${esc(x.path)}</span><span class="fig">${x.views.toLocaleString("en-IN")}</span></li>`).join("")}</ul>` : ""}` : ""}
      <div class="panel-head"><div><span class="muted">Look and feel</span><h2>Theme</h2></div></div>
      <p class="muted builder__hint">Pick a block in the preview to edit it. These settings apply to every page.</p>
      <form class="block-form" id="wb-theme" onsubmit="return false">
        <div class="three"><div class="field"><label for="th-p">Main colour</label><input type="color" id="th-p" data-t="primary" value="${esc(t.primary)}"></div>
        <div class="field"><label for="th-b">Background</label><input type="color" id="th-b" data-t="background" value="${esc(t.background)}"></div>
        <div class="field"><label for="th-t">Text</label><input type="color" id="th-t" data-t="text" value="${esc(t.text)}"></div></div>
        <div class="field"><label for="th-f">Font</label><select class="select" id="th-f" data-t="font">${[["system", "Clean (system)"], ["serif", "Elegant serif"], ["rounded", "Friendly rounded"], ["bangla", "Bangla first (Hind Siliguri)"]].map(([k, l]) => `<option value="${k}" ${t.font === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label for="th-r">Corner roundness <span class="fig" id="th-rv">${t.radius}px</span></label><input type="range" id="th-r" data-t="radius" min="0" max="28" value="${t.radius}"></div>
      </form>
      <div class="panel-head"><div><span class="muted">This page</span><h2>${esc(p.title)}</h2></div></div>
      <form class="block-form" onsubmit="return false">
        <div class="two"><div class="field"><label for="pg-t">Title</label><input class="input" id="pg-t" value="${esc(p.title)}"></div>
        <div class="field"><label for="pg-p">Address</label><input class="input fig" id="pg-p" value="${esc(p.path)}" ${p.path === "/" ? "disabled" : ""}></div></div>
        <label class="check"><input type="checkbox" id="pg-nav" ${p.showInNav ? "checked" : ""}>Show in the menu</label>
        <details class="style-box"><summary>Google and Facebook sharing (SEO)</summary>
          <div class="field"><label for="pg-st">Search title</label><input class="input" id="pg-st" maxlength="70" value="${esc(p.seoTitle || "")}" placeholder="${esc(p.title)} | ${esc(s.name)}"></div>
          <div class="field"><label for="pg-sd">Description</label><textarea class="textarea" id="pg-sd" maxlength="170" rows="3" placeholder="One or two sentences shown under the link in Google and Facebook.">${esc(p.seoDescription || "")}</textarea></div>
          <div class="field"><label for="pg-og">Share picture</label><input class="input" id="pg-og" value="${esc(p.ogImage || "")}" placeholder="https://… link to a picture"></div>
        </details>
        <div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-save-page>Save page</button><button class="btn btn--plain btn--sm" type="button" data-dup-page>${icon("i-copy", 14)}Duplicate</button>${p.path === "/" ? "" : `<button class="btn btn--plain btn--sm danger" type="button" data-del-page>Delete page</button>`}</div>
      </form>
      <div class="panel-head"><div><span class="muted">Address</span><h2>Domain</h2></div></div>
      <form class="block-form" onsubmit="return false">
        <div class="field"><label for="st-n">Site name</label><input class="input" id="st-n" value="${esc(s.name)}"></div>
        <div class="field"><label for="st-s">Free address</label><input class="input fig" id="st-s" value="${esc(s.slug)}"><span class="field__help">${esc(API.base.replace(/\/api\/v1\/?$/, ""))}/s/<b>${esc(s.slug)}</b></span></div>
        <div class="field"><label for="st-d">Your own domain</label><input class="input fig" id="st-d" value="${esc(s.customDomain || "")}" placeholder="shop.example.com"><span class="field__help">Point the domain's DNS (a CNAME record) at this server, then type it here.</span></div>
        <h3 class="h-xs">Chat and tracking</h3>
        <div class="two"><div class="field"><label for="st-wa">WhatsApp number</label><input class="input fig" id="st-wa" value="${esc(st.whatsapp || "")}" placeholder="8801XXXXXXXXX"></div>
        <div class="field"><label for="st-ms">Messenger link</label><input class="input" id="st-ms" value="${esc(st.messenger || "")}" placeholder="https://m.me/yourpage"></div></div>
        <label class="check"><input type="checkbox" id="st-cb" ${st.chatButton ? "checked" : ""}>Show a floating chat button</label>
        <label class="check"><input type="checkbox" id="st-cw" ${st.chatWidget ? "checked" : ""}>Live chat box (answers land in your Inbox)</label>
        <div class="two"><div class="field"><label for="st-px">Meta Pixel id</label><input class="input fig" id="st-px" value="${esc(st.metaPixelId || "")}" placeholder="123456789012345"></div>
        <div class="field"><label for="st-ga">Google Analytics id</label><input class="input fig" id="st-ga" value="${esc(st.gaId || "")}" placeholder="G-XXXXXXX"></div></div>
        <div class="field"><label for="st-fv">Favicon (small tab icon)</label><input class="input" id="st-fv" value="${esc(st.favicon || "")}" placeholder="https://… link to a square picture"></div>
        <div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-save-site>Save</button>${s.publishedAt ? `<button class="btn btn--plain btn--sm" type="button" data-unpublish>Take the site offline</button>` : ""}</div>
      </form>`;
  }

  function addPageDialog() {
    const dlg = document.createElement("dialog");
    dlg.className = "modal page-dialog";
    dlg.innerHTML = `<form method="dialog" class="block-form" id="np-form"><h2>New page</h2>
      <div class="tpl-pick">${wb.pageTemplates.map((t, i) => `<label class="trig ${i === 0 ? "is-on" : ""}"><input type="radio" name="np-t" value="${t.key}" ${i === 0 ? "checked" : ""}><strong>${esc(t.name)}</strong><span>${esc(t.description)}</span></label>`).join("")}</div>
      <div class="two"><div class="field"><label for="np-title">Page name</label><input class="input" id="np-title" required maxlength="60" placeholder="Eid offer"></div>
      <div class="field"><label for="np-path">Address</label><input class="input fig" id="np-path" placeholder="/eid-offer"></div></div>
      <div class="page__actions"><button class="btn btn--sm" value="ok">Add page</button><button class="btn btn--plain btn--sm" value="cancel" formnovalidate>Cancel</button></div></form>`;
    document.body.appendChild(dlg);
    const slug = (t) => "/" + (t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `page-${wb.site.pages.length + 1}`);
    let touched = false;
    $("#np-path", dlg).addEventListener("input", () => { touched = true; });
    $("#np-title", dlg).addEventListener("input", (e) => { if (!touched) $("#np-path", dlg).value = slug(e.target.value); });
    $$("input[name=np-t]", dlg).forEach((r) => r.addEventListener("change", () => $$(".trig", dlg).forEach((l) => l.classList.toggle("is-on", l.contains(r) && r.checked))));
    dlg.addEventListener("close", async () => {
      const title = $("#np-title", dlg).value.trim(), path = $("#np-path", dlg).value.trim() || slug(title), template = $("input[name=np-t]:checked", dlg).value;
      const ok = dlg.returnValue === "ok"; dlg.remove();
      if (!ok || !title) return;
      try { const pg = await API.post(`/sites/${wb.site.id}/pages`, { title, path: path.startsWith("/") ? path : "/" + path, template }); wb.site = await API.get(`/sites/${wb.site.id}`); wb.pageId = pg.id; loadPage(); drawBuilder(); toast(`${title} added at ${pg.path}.`); } catch (e) { fail(e); }
    });
    dlg.showModal(); $("#np-title", dlg).focus();
  }

  // ---- preview and saving ----
  let previewSeq = 0;
  const preview = debounce(async () => {
    if (!$("#wb-frame")) return;
    const seq = ++previewSeq;
    try {
      const res = await API.raw("POST", `/sites/${wb.site.id}/preview`, { pageId: wb.pageId, blocks: wb.blocks, theme: wb.site.theme, selectedId: wb.sel });
      const html = await res.text();
      const fr = $("#wb-frame");
      if (seq !== previewSeq || !fr) return;
      let y = 0; try { y = fr.contentWindow.scrollY; } catch {}
      fr.onload = () => { try { fr.contentWindow.scrollTo(0, y); } catch {} };
      fr.srcdoc = html;
    } catch {}
  }, 200);
  const setStatus = (s) => { wb.saving = s; const el = $("#wb-status"); if (el) el.textContent = statusText(); };
  const savePage = debounce(async () => {
    const pageId = wb.pageId, blocks = clone(wb.blocks);
    setStatus("saving");
    try {
      await API.patch(`/sites/${wb.site.id}/pages/${pageId}`, { blocks });
      const p = wb.site.pages.find((x) => x.id === pageId); if (p) p.blocks = blocks;
      wb.site.unpublishedChanges = true;
      const pb = $("[data-publish]"); if (pb) pb.textContent = publishText();
      setStatus("saved");
    } catch (e) { setStatus("error"); fail(e); }
  }, 900);
  const changed = (redraw, noSnap) => { setStatus("saving"); savePage(); if (redraw) drawBuilder(); else preview(); };
  const saveTheme = debounce(async () => { try { await API.patch(`/sites/${wb.site.id}`, { theme: wb.site.theme }); } catch (e) { fail(e); } }, 700);

  function insertBlock(type, at) {
    const d = defOf(type); if (!d) return;
    const b = { id: newId(), type, props: clone(d.defaults) };
    let i = at;
    if (i == null) {
      const selIdx = wb.blocks.findIndex((x) => x.id === wb.sel);
      const footer = wb.blocks.findIndex((x) => x.type === "footer");
      if (type === "announcement") i = 0;
      else if (type === "header") i = wb.blocks.findIndex((x) => x.type === "announcement") + 1;
      else if (selIdx >= 0) i = selIdx + 1;
      else i = footer >= 0 && type !== "footer" ? footer : wb.blocks.length;
    }
    snap(); wb.blocks.splice(i, 0, b);
    wb.sel = b.id; wb.tab = "layers";
    toast(`${d.label} added. Edit it on the right.`);
    changed(true);
  }
  const endDrag = () => { wb.dragType = null; wb.dragIndex = null; $(".builder")?.classList.remove("is-dragging"); };

  function bindBuilder() {
    const m = main();
    $("#wb-page").addEventListener("change", (e) => { wb.pageId = e.target.value; loadPage(); drawBuilder(); });
    $$("[data-dev]", m).forEach((b) => b.addEventListener("click", () => { wb.device = b.dataset.dev; $(".builder").dataset.device = wb.device; $$("[data-dev]", m).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }));
    $$("[data-tab]", m).forEach((b) => b.addEventListener("click", () => { wb.tab = b.dataset.tab; drawBuilder(); }));
    $("[data-undo]").addEventListener("click", () => undoRedo(-1));
    $("[data-redo]").addEventListener("click", () => undoRedo(1));
    $("[data-add-page]").addEventListener("click", addPageDialog);
    // Design import (modules4.js) proposes a theme and blocks; applying them goes through the normal undo history.
    $("[data-design-import]")?.addEventListener("click", () => window.DK.designImport({
      site: wb.site, page: page(),
      apply: ({ theme, blocks, mode }) => {
        snap();
        if (theme) { wb.site.theme = { ...wb.site.theme, ...theme }; saveTheme(); }
        if (blocks) wb.blocks = mode === "append" ? wb.blocks.concat(blocks) : blocks;
        wb.sel = null; setStatus("saving"); savePage(); drawBuilder();
      },
    }));
    $("[data-publish]").addEventListener("click", async (e) => {
      const b = e.currentTarget; b.disabled = true; b.setAttribute("aria-busy", "true");
      try {
        await API.patch(`/sites/${wb.site.id}/pages/${wb.pageId}`, { blocks: wb.blocks });
        wb.site = await API.post(`/sites/${wb.site.id}/publish`, {});
        setStatus("saved"); toast("Published. Your website is live."); drawBuilder();
        window.open(wb.site.url, "_blank", "noopener");
      } catch (err) { b.disabled = false; b.removeAttribute("aria-busy"); fail(err); }
    });

    // Library: click to add, or drag onto the preview or the layer list.
    $$("[data-lib]", m).forEach((el) => {
      el.addEventListener("click", () => insertBlock(el.dataset.lib));
      el.addEventListener("dragstart", (e) => { wb.dragType = el.dataset.lib; wb.dragIndex = null; e.dataTransfer.setData("text/plain", el.dataset.lib); e.dataTransfer.effectAllowed = "copy"; $(".builder").classList.add("is-dragging"); });
      el.addEventListener("dragend", endDrag);
    });
    const drop = $("#wb-drop");
    drop.addEventListener("dragover", (e) => { if (wb.dragType) { e.preventDefault(); drop.classList.add("is-over"); } });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); const t = wb.dragType; endDrag(); if (t) insertBlock(t); });

    // Layers: select, move with buttons, reorder by dragging, or drop a new block between two.
    $$("[data-select]", m).forEach((b) => b.addEventListener("click", () => { wb.sel = b.dataset.select; drawBuilder(); }));
    $$("[data-move]", m).forEach((b) => b.addEventListener("click", () => { const i = +b.dataset.move, j = i + +b.dataset.dir; snap(); [wb.blocks[i], wb.blocks[j]] = [wb.blocks[j], wb.blocks[i]]; changed(true); }));
    const clearMarks = () => $$(".layer", m).forEach((x) => x.classList.remove("drop-before", "drop-after"));
    $$("[data-layer]", m).forEach((li) => {
      const after = (e) => { const r = li.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
      li.addEventListener("dragstart", (e) => { wb.dragIndex = +li.dataset.layer; wb.dragType = null; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "layer"); li.classList.add("is-moving"); });
      li.addEventListener("dragend", () => { li.classList.remove("is-moving"); clearMarks(); });
      li.addEventListener("dragover", (e) => { if (wb.dragType == null && wb.dragIndex == null) return; e.preventDefault(); clearMarks(); li.classList.add(after(e) ? "drop-after" : "drop-before"); });
      li.addEventListener("drop", (e) => {
        e.preventDefault(); clearMarks();
        let to = +li.dataset.layer + (after(e) ? 1 : 0);
        if (wb.dragType) { const t = wb.dragType; endDrag(); insertBlock(t, to); return; }
        if (wb.dragIndex == null) return;
        const from = wb.dragIndex; endDrag();
        if (from < to) to--;
        if (from === to) return;
        snap(); const [moved] = wb.blocks.splice(from, 1); wb.blocks.splice(to, 0, moved); changed(true);
      });
    });

    // Block fields: every keystroke updates the preview; saving follows a moment later.
    const ff = $("#wb-fields");
    if (ff) {
      const b = wb.blocks.find((x) => x.id === wb.sel);
      $$("[data-f]", ff).forEach((el) => el.addEventListener(el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input", () => {
        if (!wb.typing) snap(); clearTimeout(wb.typing); wb.typing = setTimeout(() => { wb.typing = null; }, 1200);
        b.props[el.dataset.f] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value;
        changed(false);
      }));
      $("[data-deselect]").addEventListener("click", () => { wb.sel = null; drawBuilder(); });
      $(".style-box", ff)?.addEventListener("toggle", (e) => { wb.styleOpen = e.target.open; });
      $("[data-dup]").addEventListener("click", () => { snap(); const i = wb.blocks.findIndex((x) => x.id === wb.sel); const copy = { ...clone(wb.blocks[i]), id: newId() }; wb.blocks.splice(i + 1, 0, copy); wb.sel = copy.id; changed(true); });
      $("[data-del]").addEventListener("click", () => { snap(); const i = wb.blocks.findIndex((x) => x.id === wb.sel); const [gone] = wb.blocks.splice(i, 1); wb.sel = null; changed(true); toast(`${defOf(gone.type).label} removed.`); });
    }
    const tf = $("#wb-theme");
    if (tf) {
      $$("[data-t]", tf).forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => { wb.site.theme[el.dataset.t] = el.type === "range" ? Number(el.value) : el.value; if (el.type === "range") $("#th-rv").textContent = `${el.value}px`; preview(); saveTheme(); }));
      $("[data-save-page]").addEventListener("click", async () => {
        try {
          await API.patch(`/sites/${wb.site.id}/pages/${wb.pageId}`, { title: $("#pg-t").value.trim(), ...(page().path === "/" ? {} : { path: $("#pg-p").value.trim() }), showInNav: $("#pg-nav").checked, blocks: wb.blocks, seoTitle: $("#pg-st").value.trim() || null, seoDescription: $("#pg-sd").value.trim() || null, ogImage: $("#pg-og").value.trim() || null });
          wb.site = await API.get(`/sites/${wb.site.id}`); loadPage(); drawBuilder(); toast("Page saved.");
        } catch (e) { fail(e); }
      });
      $("[data-dup-page]").addEventListener("click", async () => {
        try { const pg = await API.post(`/sites/${wb.site.id}/pages/${wb.pageId}/duplicate`, {}); wb.site = await API.get(`/sites/${wb.site.id}`); wb.pageId = pg.id; loadPage(); drawBuilder(); toast(`Copy made at ${pg.path}. It is hidden from the menu.`); } catch (e) { fail(e); }
      });
      $("[data-del-page]")?.addEventListener("click", async () => {
        if (!confirm(`Delete the page “${page().title}”? This cannot be undone.`)) return;
        try { await API.del(`/sites/${wb.site.id}/pages/${wb.pageId}`); wb.site = await API.get(`/sites/${wb.site.id}`); wb.pageId = wb.site.pages[0].id; loadPage(); drawBuilder(); toast("Page deleted."); } catch (e) { fail(e); }
      });
      $("[data-save-site]").addEventListener("click", async () => {
        try { wb.site = await API.patch(`/sites/${wb.site.id}`, { name: $("#st-n").value.trim(), slug: $("#st-s").value.trim().toLowerCase(), customDomain: $("#st-d").value.trim().toLowerCase() || null, settings: { whatsapp: $("#st-wa").value.replace(/[^\d]/g, ""), messenger: $("#st-ms").value.trim(), chatButton: $("#st-cb").checked, chatWidget: $("#st-cw").checked, metaPixelId: $("#st-px").value.trim(), gaId: $("#st-ga").value.trim(), favicon: $("#st-fv").value.trim() } }); drawBuilder(); toast("Saved."); } catch (e) { fail(e); }
      });
      $("[data-unpublish]")?.addEventListener("click", async () => {
        if (!confirm("Take the website offline? Visitors will see a ‘coming soon’ page until you publish again.")) return;
        try { wb.site = await API.post(`/sites/${wb.site.id}/unpublish`, {}); drawBuilder(); toast("The website is offline."); } catch (e) { fail(e); }
      });
    }
  }
  // Clicking a block inside the preview selects it here.
  addEventListener("message", (e) => {
    if (!e.data || e.data.type !== "dk-select-block" || !wb.site || !window.UI || U().parse().mod !== "website") return;
    if (!wb.blocks.some((b) => b.id === e.data.id)) return;
    wb.sel = e.data.id; wb.tab = "layers"; drawBuilder();
  });
})();
