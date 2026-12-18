/* Dakghor: users and permissions, the order workflow (every status, hold, follow-up, duplicates, exchanges, refunds,
   printing), stock at each outlet with product costing, inquiries, abandoned carts, reviews, checkout blocking,
   import and export, ads against sales, automatic confirmation calls, voice message transcription and design import.
   Screens register on window.SCREENS; dialogs other files use live on window.DK. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const U = () => window.UI;
  const D = () => window.DATA;
  const main = () => document.getElementById("main");
  const icon = (id, s = 18) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const toast = (t) => U().toast(t);
  const fail = (e) => U().fail(e);
  const tk = (paisa) => { const v = Math.round(paisa || 0) / 100; return `<span class="tk">৳</span>${v.toLocaleString("en-IN", Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
  const tkPlain = (paisa) => `৳${(Math.round(paisa || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const num = (n) => Number(n || 0).toLocaleString("en-IN");
  const day = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
  const stamp = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : day(d); };
  const isoDay = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const localDT = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
  const loading = (label = "Loading") => { main().innerHTML = `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 5 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">${label}</span></div>`; };
  const stale = (mod) => U().parse().mod !== mod;
  const head = (title, sub, actions = "") => `<div class="page__head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${actions ? `<div class="page__actions">${actions}</div>` : ""}</div>`;
  const empty = (title, text) => `<div class="empty"><h2>${title}</h2><p>${text}</p></div>`;
  const busy = async (btn, fn) => { if (!btn) return fn(); btn.disabled = true; btn.setAttribute("aria-busy", "true"); try { return await fn(); } finally { btn.disabled = false; btn.removeAttribute("aria-busy"); } };
  const SCREENS = window.SCREENS = window.SCREENS || {};
  const DK = window.DK = window.DK || {};
  const modal = (...a) => DK.modal(...a);
  const rerender = () => window.__route && window.__route();
  const tabsHtml = (items, current, href) => `<div class="tabs" role="tablist">${items.map(([k, l, n]) => `<a class="tab" role="tab" href="${href(k)}" aria-selected="${current === k}">${l}${n != null ? `<span class="fig">${num(n)}</span>` : ""}</a>`).join("")}</div>`;
  const onRows = (root = main()) => $$("tr[data-href]", root).forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a,button,input,select,label")) location.hash = tr.dataset.href; }));
  const waLink = (phone, text) => `https://wa.me/${String(phone || "").replace(/\D/g, "").replace(/^0/, "880")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  const saveFile = async (path, name) => {
    const res = await API.raw("GET", path);
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.message || `Download failed (${res.status})`); }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  /* ---------- access: what this login may open and change ---------- */
  const ACC = () => D().access;
  const can = (mod, lvl = "view") => { const a = ACC(); if (!a) return true; const v = a.modules[mod] || "none"; return lvl === "view" ? v !== "none" : v === "edit"; };
  const flag = (k) => { const a = ACC(); return !a || !!a.flags[k]; };
  DK.can = can; DK.flag = flag;

  /* =====================================================================
     VOICE MESSAGES: play and transcribe (inbox bubbles are drawn by app.js)
     ===================================================================== */
  const dur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  const WAVE = [5, 9, 14, 8, 12, 18, 10, 6, 13, 16, 9, 5, 11, 15, 7, 12, 8, 14, 6, 10];
  DK.voiceBubble = (m) => {
    const t = m.transcript, demo = D().transcriber === "demo", canEdit = can("inbox", "edit");
    return `<div class="bubble voice" data-voice="${esc(m._id)}">
      <div class="voice__row"><button class="icon-btn voice__play" type="button" data-play-audio="${esc(m._id)}" aria-label="Play the voice message">${icon("i-play", 16)}</button><span class="voice__wave" aria-hidden="true">${WAVE.map((h) => `<i style="height:${h}px"></i>`).join("")}</span><span class="voice__len fig">${m.seconds ? dur(m.seconds) : icon("i-mic", 14)}</span></div>
      ${t ? `<p class="voice__text"${t.lang ? ` lang="${esc(t.lang)}"` : ""}>${esc(t.text)}</p><p class="voice__foot">${t.provider === "demo" ? `${icon("i-alert", 12)}Sample text: add an OpenAI or Deepgram key for real transcripts` : `${icon("i-spark", 12)}Transcribed by AI`}${canEdit ? ` · <button class="linkish" type="button" data-transcribe="${esc(m._id)}" data-again="1">Transcribe again</button>` : ""}</p>`
        : canEdit ? `<button class="btn btn--quiet btn--sm voice__btn" type="button" data-transcribe="${esc(m._id)}">${icon("i-spark", 14)}Transcribe${demo ? " (demo)" : ""}</button>` : `<p class="voice__foot">Voice message</p>`}
    </div>`;
  };
  const findMsg = (id) => { for (const c of D().conversations || []) { const m = c.messages.find((x) => x._id === id); if (m) return m; } return null; };
  let playing = null;
  document.addEventListener("click", async (e) => {
    const tb = e.target.closest("[data-transcribe]");
    if (tb) {
      const id = tb.dataset.transcribe, again = !!tb.dataset.again;
      const box = tb.closest("[data-voice]");
      tb.disabled = true; tb.setAttribute("aria-busy", "true");
      if (!again) tb.innerHTML = `${icon("i-spark", 14)}Listening…`;
      try {
        const t = await API.post(`/messages/${id}/transcribe`, again ? { again: true } : {});
        const m = findMsg(id);
        if (m) { m.transcript = t; if (box) box.outerHTML = DK.voiceBubble(m); }
        toast(t.provider === "demo" ? "Demo transcript added. Add an OpenAI or Deepgram key for real ones." : "Voice message transcribed.");
      } catch (err) { tb.disabled = false; tb.removeAttribute("aria-busy"); if (!again) tb.innerHTML = `${icon("i-spark", 14)}Transcribe`; fail(err); }
      return;
    }
    const pb = e.target.closest("[data-play-audio]");
    if (pb) {
      const id = pb.dataset.playAudio;
      if (playing && playing.id === id) { playing.audio.pause(); playing = null; pb.innerHTML = icon("i-play", 16); return; }
      if (playing) playing.audio.pause();
      pb.setAttribute("aria-busy", "true");
      try {
        const res = await API.raw("GET", `/messages/${id}/audio`);
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.message || "Could not load the voice message"); }
        const audio = new Audio(URL.createObjectURL(await res.blob()));
        playing = { id, audio };
        audio.addEventListener("ended", () => { playing = null; pb.innerHTML = icon("i-play", 16); });
        await audio.play();
        pb.innerHTML = icon("i-pause", 16);
      } catch (err) { fail(err); } finally { pb.removeAttribute("aria-busy"); }
    }
  });

  /* =====================================================================
     ORDERS: every status, bulk actions, hold, follow-up, duplicates, exchanges, refunds, printing
     ===================================================================== */
  const ST = { UNPROCESSED: "Unprocessed", PENDING: "Pending", ON_HOLD: "On hold", CONFIRMED: "Confirmed", PACKING: "Packing", PICKUP_BOOKED: "In courier", IN_TRANSIT: "Shipped", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  const ST_KEYS = Object.keys(ST);
  const OPEN = ["UNPROCESSED", "PENDING", "ON_HOLD", "CONFIRMED", "PACKING"];
  const stChip = (s) => `<span class="st st--${esc(String(s).toLowerCase())}">${esc(ST[s] || s)}</span>`;
  const NEXT = { UNPROCESSED: ["PENDING", "Mark checked"], PENDING: ["CONFIRMED", "Confirm"], ON_HOLD: ["CONFIRMED", "Release and confirm"], CONFIRMED: ["PACKING", "Start packing"], PACKING: ["PICKUP_BOOKED", "Handed to courier"], PICKUP_BOOKED: ["IN_TRANSIT", "Mark shipped"], IN_TRANSIT: ["DELIVERED", "Mark delivered"] };
  const HOLD_REASONS = ["Customer not answering", "Waiting for advance payment", "Product out of stock", "Customer asked to wait", "Address not clear", "Checking the customer's history"];
  const WORK_TABS = ["follow_up", "duplicates", "exchanges", "refund_due"];
  const AD_LABEL = { meta: "Meta (Facebook, Instagram)", tiktok: "TikTok", google: "Google", other: "Other ad" };
  const os = { picked: new Set(), size: localStorage.getItem("dk_print") || "" };

  SCREENS.orders = async (r) => {
    const f = r.q.get("f") || "all", q = r.q.get("q") || "", via = r.q.get("via") || "";
    if (!$(".ord4", main())) loading("Loading orders");
    let list, sel = null;
    try {
      const qs = new URLSearchParams({ f, limit: "80" }); if (q) qs.set("q", q); if (via) qs.set("via", via);
      list = await API.get(`/orders?${qs}`);
      const id = r.id || (list.items[0] && String(list.items[0].number));
      if (id) sel = list.items.find((o) => String(o.number) === id) ? await API.get(`/orders/${id}`) : await API.get(`/orders/${id}`).catch(() => null);
      if (!os.sizes) os.sizes = await API.get("/orders/meta/print-sizes").catch(() => []);
    } catch (e) { fail(e); return; }
    if (stale("orders")) return;
    for (const id of [...os.picked]) if (!list.items.some((o) => o.id === id)) os.picked.delete(id);
    drawOrders(r, { f, q, via }, list, sel);
  };

  function drawOrders(r, flt, list, sel) {
    const link = (extra = {}) => { const p = new URLSearchParams(); const all = { ...flt, ...extra }; Object.entries(all).forEach(([k, v]) => { if (v && !(k === "f" && v === "all")) p.set(k, v); }); const t = p.toString(); return t ? "?" + t : ""; };
    const idPart = sel ? `/${sel.number}` : "";
    const statusTabs = list.tabs.filter((t) => !WORK_TABS.includes(t.key));
    const workTabs = list.tabs.filter((t) => WORK_TABS.includes(t.key));
    const editable = can("orders", "edit");
    const rows = list.items;
    const allPicked = rows.length && rows.every((o) => os.picked.has(o.id));
    main().innerHTML = `<div class="page ord4">
      ${head("Orders", "Every order from chats, calls, the counter and your website, from unprocessed to delivered.", `
        ${editable ? `<button class="btn btn--sm" type="button" data-new-order>${icon("i-plus", 16)}New order</button>` : ""}
        ${flag("export") && can("data") ? `<a class="btn btn--quiet btn--sm" href="#/data">Import or export</a>` : ""}`)}
      ${tabsHtml(statusTabs.map((t) => [t.key, t.label, list.counts[t.key]]), flt.f, (k) => `#/orders${link({ f: k })}`)}
      <div class="ord4__work" role="group" aria-label="Needs attention">${workTabs.map((t) => `<a class="pill-link ${flt.f === t.key ? "is-on" : ""} ${list.counts[t.key] ? "has" : ""}" href="#/orders${link({ f: flt.f === t.key ? "all" : t.key })}">${icon({ follow_up: "i-clock", duplicates: "i-copy", exchanges: "i-swap", refund_due: "i-wallet" }[t.key], 14)}${t.label}<span class="fig">${num(list.counts[t.key])}</span></a>`).join("")}
        <form class="ord4__search" id="o-search">${icon("i-search", 16)}<label class="visually-hidden" for="o-q">Search orders</label><input id="o-q" class="input" type="search" placeholder="Order number, name, phone or tracking" value="${esc(flt.q)}"></form></div>
      ${editable ? `<div class="bulkbar" id="bulkbar" ${os.picked.size ? "" : "hidden"}><strong><span class="fig" id="bulk-n">${os.picked.size}</span> selected</strong>
        <label class="visually-hidden" for="bulk-st">Change status</label><select id="bulk-st" class="select select--sm"><option value="">Change status to…</option>${ST_KEYS.map((k) => `<option value="${k}">${ST[k]}</option>`).join("")}</select><button class="btn btn--sm" type="button" data-bulk-status>Apply</button>
        <span class="bulkbar__sep"></span>${printPicker("bulk-size")}<button class="btn btn--quiet btn--sm" type="button" data-bulk-print>${icon("i-print", 14)}Print</button>
        <button class="btn btn--plain btn--sm" type="button" data-bulk-clear>Clear</button></div>` : ""}
      <div class="orders">
        <div class="table-wrap">${rows.length ? `<table class="table ord4__table">
          <thead><tr>${editable ? `<th scope="col" class="pick-col"><input type="checkbox" id="pick-all" aria-label="Select all on this page" ${allPicked ? "checked" : ""}></th>` : ""}<th scope="col">Order</th><th scope="col">Customer</th><th scope="col" class="hide-sm">Came from</th><th scope="col">Status</th><th scope="col" class="num">Total</th><th scope="col" class="hide-sm">Created</th></tr></thead>
          <tbody>${rows.map((o) => `<tr data-href="#/orders/${o.number}${link()}" ${sel && sel.id === o.id ? 'aria-selected="true"' : ""}>
            ${editable ? `<td class="pick-col"><input type="checkbox" data-pick="${o.id}" aria-label="Select order ${o.number}" ${os.picked.has(o.id) ? "checked" : ""}></td>` : ""}
            <td><a class="fig" href="#/orders/${o.number}${link()}">${o.number}</a>${o.duplicateOfId ? ` <span class="flag flag--warn" title="Same phone ordered recently">Duplicate?</span>` : ""}${o.followUpAt && new Date(o.followUpAt) <= new Date() && OPEN.includes(o.status) ? ` <span class="flag" title="Follow up ${esc(day(o.followUpAt))}">${icon("i-clock", 12)}</span>` : ""}${o.refundDuePaisa ? ` <span class="flag flag--warn" title="Refund due">${icon("i-wallet", 12)}</span>` : ""}</td>
            <td>${esc(o.customerName)}<br><span class="muted fig">${esc(o.phone || "")}</span></td>
            <td class="hide-sm">${DK.viaChip ? DK.viaChip(o.via, o.links) : esc(o.via)}${o.ad ? ` <span class="chip chip--quiet" title="${esc(o.ad.campaignName || "")}">Ad</span>` : ""}</td>
            <td>${stChip(o.status)}</td>
            <td class="num fig">${tk(o.totalPaisa)}</td>
            <td class="hide-sm muted">${esc(ago(o.createdAt))}</td></tr>`).join("")}</tbody></table>${list.nextCursor ? `<p class="muted ord4__more">Showing the latest ${rows.length}. Search or pick a tab to narrow it down.</p>` : ""}`
          : flt.q ? empty("No orders match", `Nothing for “${esc(flt.q)}”. <a href="#/orders${link({ q: "" })}">Clear the search</a>.`)
          : empty(flt.f === "all" ? "No orders yet" : "Nothing here", flt.f === "follow_up" ? "Orders you set a follow-up date for show here on that day." : flt.f === "duplicates" ? "When the same phone orders again within a short time, the new order is flagged here so you don't ship twice." : flt.f === "refund_due" ? "Money you owe customers (returns, cancelled paid orders, exchanges for less) shows here until you pay it." : "Orders from chats, comments, calls, the shop counter and your website land here.")}</div>
        <aside class="desk-panel ord4__panel" aria-label="Order details">${sel ? orderPanel(sel) : empty("Pick an order", "Its items, payment, courier, chats and history show here.")}</aside>
      </div></div>`;
    bindOrders(r, flt, list, sel, link, idPart);
  }

  const printPicker = (id) => `<label class="visually-hidden" for="${id}">Paper size</label><select id="${id}" class="select select--sm" data-print-size>${(os.sizes || []).map((s) => `<option value="${s.key}" ${os.size === s.key ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>`;

  function orderPanel(o) {
    const editable = can("orders", "edit");
    const sub = o.items.reduce((n, i) => n + i.quantity * i.unitPricePaisa, 0);
    const next = NEXT[o.status];
    const ended = ["DELIVERED", "RETURNED", "CANCELLED"].includes(o.status);
    const fu = o.followUpAt ? new Date(o.followUpAt) : null;
    return `<div class="op">
      <div class="op__head"><h2>Order <span class="fig">${o.number}</span></h2>${stChip(o.status)}</div>
      ${o.duplicateOfId ? `<div class="alert" role="note">${icon("i-copy", 16)}<div><strong>Looks like a repeat order</strong><p id="dup-note">The same phone ordered shortly before. Check before you ship twice.</p></div>${editable ? `<div class="alert__act"><button class="btn btn--quiet btn--sm" type="button" data-not-dup>Not a duplicate</button><button class="btn btn--plain btn--sm" type="button" data-cancel-dup>Cancel this one</button></div>` : ""}</div>` : ""}
      ${o.status === "ON_HOLD" ? `<div class="alert alert--hold" role="note">${icon("i-pause", 16)}<div><strong>On hold${o.holdReason ? `: ${esc(o.holdReason)}` : ""}</strong>${fu ? `<p>Look at it again on ${esc(stamp(fu))}.</p>` : ""}</div></div>` : fu && !ended ? `<div class="alert ${fu <= new Date() ? "" : "alert--ok"}" role="note">${icon("i-clock", 16)}<div><strong>Follow up ${fu <= new Date() ? "due" : "on"} ${esc(stamp(fu))}</strong></div>${editable ? `<div class="alert__act"><button class="btn btn--quiet btn--sm" type="button" data-fu-done>Done</button></div>` : ""}</div>` : ""}
      ${o.refundDuePaisa ? `<div class="alert" role="note">${icon("i-wallet", 16)}<div><strong>${tk(o.refundDuePaisa)} refund due to the customer</strong><p>Pay it below, then it leaves the Refund due list.</p></div></div>` : ""}
      ${editable && !ended ? `<div class="op__step">
        ${next ? `<button class="btn btn--sm" type="button" data-next="${next[0]}">${next[1]}</button>` : ""}
        <label class="visually-hidden" for="op-st">Status</label><select id="op-st" class="select select--sm">${ST_KEYS.map((k) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${ST[k]}</option>`).join("")}</select>
        ${o.status !== "ON_HOLD" ? `<button class="btn btn--quiet btn--sm" type="button" data-hold>${icon("i-pause", 14)}Hold</button>` : ""}
        <button class="btn btn--plain btn--sm" type="button" data-fu>${icon("i-clock", 14)}Follow up</button></div>` : ""}
      <div id="op-risk" class="op__risk"></div>
      <table class="slip__lines op__lines"><tbody>
        ${o.items.map((i) => `<tr><td>${esc(i.name)}${i.quantity > 1 ? ` <span class="muted">x${i.quantity}</span>` : ""}</td><td class="fig">${tk(i.quantity * i.unitPricePaisa)}</td></tr>`).join("")}
        ${o.discountPaisa ? `<tr><td>Discount</td><td class="fig">−${tk(o.discountPaisa)}</td></tr>` : ""}
        <tr><td>Delivery</td><td class="fig">${tk(o.deliveryChargePaisa)}</td></tr>
        <tr class="total"><td>Total</td><td class="fig">${tk(o.totalPaisa)}</td></tr>
        ${o.paidPaisa ? `<tr><td>Paid</td><td class="fig">${tk(o.paidPaisa)}</td></tr>` : ""}
        ${o.duePaisa && !["RETURNED", "CANCELLED"].includes(o.status) ? `<tr><td><strong>${o.source === "POS" ? "Due" : "To collect"}</strong></td><td class="fig"><strong>${tk(o.duePaisa)}</strong></td></tr>` : ""}
      </tbody></table>
      ${flag("seeProfit") && o.costKnown ? `<p class="muted op__profit">Profit ${tk(o.profitPaisa)}${o.marginPct != null ? ` (${o.marginPct}% margin)` : ""}</p>` : ""}
      <dl class="facts op__facts">
        <dt>Customer</dt><dd>${esc(o.customerName)}${o.phone ? `<br><a class="fig" href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : ""}</dd>
        <dt>Deliver to</dt><dd>${esc(o.address || "–")}</dd>
        <dt>Payment</dt><dd>${esc({ COD: "Cash on delivery", BKASH: "bKash", NAGAD: "Nagad", CARD: "Card", CASH: "Cash", MIXED: "Mixed" }[o.paymentMode] || o.paymentMode)}, ${esc((o.paymentStatus || "").toLowerCase())}</dd>
        <dt>Came from</dt><dd>${editable ? `<label class="visually-hidden" for="op-origin">Came from</label><select id="op-origin" class="select select--sm">${Object.entries(DK.VIA || {}).map(([k, [l]]) => `<option value="${k}" ${o.via === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : esc(o.via)}</dd>
        <dt>Ad</dt><dd>${o.ad ? `${esc(AD_LABEL[o.ad.provider] || o.ad.provider)}${o.ad.campaignName ? `<br><span class="muted">${esc(o.ad.campaignName)}</span>` : ""}` : `<span class="muted">Not from a known ad</span>`} ${editable ? `<button class="linkish" type="button" data-ad>${o.ad ? "Change" : "Set"}</button>` : ""}</dd>
        <dt>Courier</dt><dd>${o.trackingCode ? `${esc(o.courierName || o.courier)}, <span class="fig">${esc(o.trackingCode)}</span>` : o.source === "POS" ? "Sold at the counter" : `<span class="muted">Not booked</span>`}</dd>
        ${o.externalRef ? `<dt>Imported</dt><dd class="fig">${esc(o.externalRef)}</dd>` : ""}
        ${o.note ? `<dt>Note</dt><dd>${esc(o.note)}</dd>` : ""}
      </dl>
      ${editable && !o.trackingCode && o.source !== "POS" && !ended ? `<div class="op__row"><label class="visually-hidden" for="op-courier">Courier</label><select class="select select--sm" id="op-courier"><option value="">Default courier</option></select><button class="btn btn--sm" type="button" data-book>${icon("i-truck", 14)}Book courier</button></div>` : ""}
      <div class="op__row">${printPicker("op-size")}<button class="btn btn--quiet btn--sm" type="button" data-print>${icon("i-print", 14)}Print</button>
        ${editable && o.phone && OPEN.includes(o.status) && can("calls", "edit") ? `<button class="btn btn--quiet btn--sm" type="button" data-confirm-call title="An automatic call asks the customer to press 1 to confirm or 2 to cancel">${icon("i-phone", 14)}Confirmation call</button>` : ""}
        ${o.conversationId || (o.links[0] || {}).conversationId ? `<a class="btn btn--plain btn--sm" href="#/messages/${o.conversationId || o.links[0].conversationId}">Open the chat</a>` : ""}</div>
      ${editable && o.duePaisa > 0 && !["RETURNED", "CANCELLED"].includes(o.status) ? `<div class="op__row"><button class="btn btn--quiet btn--sm" type="button" data-paylink>Send payment link</button><button class="btn btn--plain btn--sm" type="button" data-record>Record a payment</button></div>` : ""}
      ${editable && ["DELIVERED", "IN_TRANSIT", "PICKUP_BOOKED", "CONFIRMED", "PACKING"].includes(o.status) || o.exchanges.length ? `<section class="op__sec"><div class="section-head"><h3 class="h-sm">Exchanges</h3>${editable && o.status !== "CANCELLED" ? `<button class="btn btn--plain btn--sm" type="button" data-exchange>${icon("i-swap", 14)}Open an exchange</button>` : ""}</div>
        ${o.exchanges.length ? `<ul class="xlist">${o.exchanges.map((x) => exchangeItem(x, editable)).join("")}</ul>` : `<p class="muted">Customer wants a different size or colour? Open an exchange. You can open more than one for the same order.</p>`}</section>` : ""}
      ${o.refunds.length || (editable && o.paidPaisa > 0) ? `<section class="op__sec"><div class="section-head"><h3 class="h-sm">Refunds</h3>${editable ? `<button class="btn btn--plain btn--sm" type="button" data-refund>${icon("i-wallet", 14)}Add a refund</button>` : ""}</div>
        ${o.refunds.length ? `<ul class="xlist">${o.refunds.map((f) => refundItem(f, editable)).join("")}</ul>` : `<p class="muted">Nothing refunded.</p>`}</section>` : ""}
      <div id="op-chats"></div>
      <section class="op__sec"><h3 class="h-sm">History</h3><ol class="timeline">${o.timeline.slice().sort((a, b) => new Date(a.at) - new Date(b.at)).map((e) => `<li data-done="true">${icon(["RETURNED", "CANCELLED"].includes(e.status) ? "i-alert" : "i-check", 16)}<span>${esc(e.note || ST[e.status] || e.status)}${e.by && e.by !== "SYSTEM" && e.by !== "HUMAN" ? ` <span class="muted">by the ${esc(e.by.toLowerCase())}</span>` : ""}</span><span class="muted">${esc(stamp(e.at))}</span></li>`).join("")}</ol></section>
    </div>`;
  }

  const X_STATUS = { OPEN: "Open", SENT: "New items sent", RECEIVED: "Old items received", COMPLETED: "Completed", CANCELLED: "Cancelled" };
  const X_NEXT = { OPEN: ["SENT", "New items sent"], SENT: ["RECEIVED", "Old items received"], RECEIVED: ["COMPLETED", "Complete"] };
  function exchangeItem(x, editable) {
    const ret = (x.returnItems || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ") || "nothing";
    const neu = (x.newItems || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ") || "nothing";
    const diff = x.priceDiffPaisa;
    return `<li class="xitem"><div class="xitem__top"><strong>Exchange ${x.number}</strong><span class="chip ${x.status === "CANCELLED" ? "chip--quiet" : x.status === "COMPLETED" ? "chip--ok" : ""}">${X_STATUS[x.status]}</span></div>
      <p>Back: ${ret}<br>Out: ${neu}</p>
      <p class="muted">${diff > 0 ? `Customer pays ${tk(diff)} more` : diff < 0 ? `Refund ${tk(-diff)} to the customer` : "Same price"}${x.deliveryChargePaisa ? `, delivery ${tk(x.deliveryChargePaisa)}` : ""}${x.reason ? ` · ${esc(x.reason)}` : ""}${x.trackingCode ? ` · tracking <span class="fig">${esc(x.trackingCode)}</span>` : ""}</p>
      ${editable && X_NEXT[x.status] ? `<div class="dk-row"><button class="btn btn--quiet btn--sm" type="button" data-x-next="${x.id}" data-x-to="${X_NEXT[x.status][0]}">${X_NEXT[x.status][1]}</button><button class="btn btn--plain btn--sm" type="button" data-x-cancel="${x.id}">Cancel</button></div>` : ""}</li>`;
  }
  const R_STATUS = { DUE: "Due", PAID: "Paid", CANCELLED: "Cancelled" };
  const refundItem = (f, editable) => `<li class="xitem"><div class="xitem__top"><strong>${tk(f.amountPaisa)}</strong><span class="chip ${f.status === "DUE" ? "chip--warn" : f.status === "PAID" ? "chip--ok" : "chip--quiet"}">${R_STATUS[f.status]}</span></div>
    <p class="muted">${esc(f.reason)}${f.status === "PAID" ? ` · ${esc(f.method || "")}${f.reference ? ` <span class="fig">${esc(f.reference)}</span>` : ""}, ${esc(day(f.paidAt))}` : ""}</p>
    ${editable && f.status === "DUE" ? `<div class="dk-row"><button class="btn btn--quiet btn--sm" type="button" data-r-pay="${f.id}" data-r-amt="${f.amountPaisa}">Mark paid</button><button class="btn btn--plain btn--sm" type="button" data-r-cancel="${f.id}">Cancel</button></div>` : ""}</li>`;

  function bindOrders(r, flt, list, sel, link) {
    const m = main();
    onRows(m);
    $("#o-search").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/orders${link({ q: $("#o-q").value.trim() })}`; });
    $("[data-new-order]")?.addEventListener("click", () => DK.orderDialog({ onDone: rerender }));
    $$("[data-print-size]", m).forEach((s) => s.addEventListener("change", () => { os.size = s.value; localStorage.setItem("dk_print", s.value); $$("[data-print-size]", m).forEach((x) => (x.value = s.value)); }));
    // bulk
    const bar = $("#bulkbar");
    const sync = () => { if (!bar) return; bar.hidden = !os.picked.size; $("#bulk-n").textContent = os.picked.size; };
    $$("[data-pick]", m).forEach((c) => c.addEventListener("change", () => { c.checked ? os.picked.add(c.dataset.pick) : os.picked.delete(c.dataset.pick); sync(); }));
    $("#pick-all")?.addEventListener("change", (e) => { list.items.forEach((o) => (e.target.checked ? os.picked.add(o.id) : os.picked.delete(o.id))); $$("[data-pick]", m).forEach((c) => (c.checked = e.target.checked)); sync(); });
    $("[data-bulk-clear]")?.addEventListener("click", () => { os.picked.clear(); $$("[data-pick]", m).forEach((c) => (c.checked = false)); if ($("#pick-all")) $("#pick-all").checked = false; sync(); });
    $("[data-bulk-status]")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const status = $("#bulk-st").value; if (!status) { toast("Pick the status to move them to."); return; }
      if (["CANCELLED", "RETURNED"].includes(status) && !confirm(`Mark ${os.picked.size} orders as ${ST[status].toLowerCase()}? Their stock goes back.`)) return;
      try {
        const res = await API.post("/orders/bulk", { ids: [...os.picked], status });
        toast(`${res.done.length} moved to ${ST[status]}.${res.failed.length ? ` ${res.failed.length} could not: ${res.failed[0].error}` : ""}`);
        os.picked.clear(); rerender();
      } catch (err) { fail(err); }
    }));
    $("[data-bulk-print]")?.addEventListener("click", () => { if (!os.picked.size) return; API.openHtml(`/orders/print?ids=${[...os.picked].join(",")}${os.size ? `&size=${os.size}` : ""}`).catch(fail); });
    if (!sel) return;
    bindOrderPanel(sel);
  }

  function bindOrderPanel(o) {
    const m = main();
    const after = (msg) => { if (msg) toast(msg); rerender(); };
    const setStatus = async (status, note) => { await API.patch(`/orders/${o.id}/status`, { status, note }); after(`Order ${o.number}: ${ST[status]}.`); };
    $("[data-next]", m)?.addEventListener("click", (e) => busy(e.currentTarget, () => setStatus(e.currentTarget.dataset.next).catch(fail)));
    $("#op-st")?.addEventListener("change", (e) => {
      const s = e.target.value; if (s === o.status) return;
      if (s === "ON_HOLD") { e.target.value = o.status; holdDialog(o); return; }
      if (["CANCELLED", "RETURNED"].includes(s) && !confirm(`Mark order ${o.number} as ${ST[s].toLowerCase()}? Its items go back into stock${o.paidPaisa ? " and the paid amount is added to Refund due" : ""}.`)) { e.target.value = o.status; return; }
      setStatus(s).catch((err) => { e.target.value = o.status; fail(err); });
    });
    $("[data-hold]", m)?.addEventListener("click", () => holdDialog(o));
    $("[data-fu]", m)?.addEventListener("click", () => followUpDialog(o));
    $("[data-fu-done]", m)?.addEventListener("click", () => API.patch(`/orders/${o.id}/follow-up`, { at: null }).then(() => after("Follow-up done.")).catch(fail));
    $("[data-not-dup]", m)?.addEventListener("click", () => API.post(`/orders/${o.id}/not-duplicate`, {}).then(() => after("Marked as a separate order.")).catch(fail));
    $("[data-cancel-dup]", m)?.addEventListener("click", () => { if (confirm(`Cancel order ${o.number} as a duplicate?`)) setStatus("CANCELLED", "Duplicate order").catch(fail); });
    if (o.duplicateOfId) API.get(`/orders/${o.duplicateOfId}`).then((d) => { const n = $("#dup-note"); if (n) n.innerHTML = `${esc(d.customerName)} already has order <a class="fig" href="#/orders/${d.number}">${d.number}</a> (${esc(ST[d.status] || d.status)}, ${tk(d.totalPaisa)}) from ${esc(ago(d.createdAt))}. Check before you ship twice.`; }).catch(() => {});
    $("#op-origin")?.addEventListener("change", (e) => API.patch(`/orders/${o.id}/origin`, { origin: e.target.value }).then(() => toast("Saved.")).catch(fail));
    $("[data-ad]", m)?.addEventListener("click", () => adDialog(o));
    $("[data-print]", m)?.addEventListener("click", () => API.openHtml(`/orders/${o.id}/invoice${os.size ? `?size=${os.size}` : ""}`).catch(fail));
    $("[data-confirm-call]", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try { const c = await API.post(`/orders/${o.id}/confirm-call`, {}); toast(c.provider === "demo" ? "Demo call placed. Answer it in Call center → Auto calls." : `Calling ${o.customerName} now.`); }
      catch (err) { fail(err); }
    }));
    // courier
    const pick = $("#op-courier");
    if (pick) API.get("/couriers").then((cs) => { pick.innerHTML = cs.filter((c) => c.active).map((c) => `<option value="${esc(c.provider)}" ${c.isDefault ? "selected" : ""}>${esc(c.provider === "manual" ? (c.credentials.courierName || c.name) : c.name)}</option>`).join("") || `<option value="">No courier connected</option>`; }).catch(() => {});
    $("[data-book]", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const provider = pick && pick.value ? pick.value : undefined, body = { provider };
      if (provider === "manual") { const code = (prompt("Tracking number from the courier") || "").trim(); if (!code) return; body.trackingCode = code; }
      try { await API.post(`/orders/${o.id}/book-courier`, body); after(`Courier booked for order ${o.number}.`); } catch (err) { fail(err); }
    }));
    $("[data-paylink]", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      try {
        const res = await API.post(`/orders/${o.id}/payment-link`, {});
        if (o.conversationId) { await API.send(o.conversationId, res.message); toast(`Payment link sent to ${o.customerName} in the chat.`); }
        else { await navigator.clipboard?.writeText(res.url).catch(() => {}); toast("Payment link copied. Paste it to the customer."); }
      } catch (err) { fail(err); }
    }));
    $("[data-record]", m)?.addEventListener("click", () => paymentDialog(o));
    $("[data-exchange]", m)?.addEventListener("click", () => exchangeDialog(o));
    $("[data-refund]", m)?.addEventListener("click", () => refundDialog(o));
    bindAfterSale(m, after);
    if (DK.orderChatsSection) DK.orderChatsSection({ _id: o.id, id: String(o.number), via: o.via, customer: o.customerName }, $("#op-chats"));
    // the customer's history with this shop, before confirming a COD parcel
    if (o.phone && can("customers")) API.get(`/lists/check?phone=${encodeURIComponent(o.phone)}`).then((k) => riskCard(k, o)).catch(() => {});
  }
  function bindAfterSale(root, after) {
    $$("[data-x-next]", root).forEach((b) => b.addEventListener("click", () => busy(b, async () => {
      const to = b.dataset.xTo, body = { status: to };
      if (to === "SENT") { const code = (prompt("Tracking number for the new items (optional)") || "").trim(); if (code) body.trackingCode = code; }
      try { await API.patch(`/exchanges/${b.dataset.xNext}`, body); after(to === "RECEIVED" ? "Old items are back in stock." : "Exchange updated."); } catch (err) { fail(err); }
    })));
    $$("[data-x-cancel]", root).forEach((b) => b.addEventListener("click", () => { if (confirm("Cancel this exchange? New items go back into stock.")) API.patch(`/exchanges/${b.dataset.xCancel}`, { status: "CANCELLED" }).then(() => after("Exchange cancelled.")).catch(fail); }));
    $$("[data-r-pay]", root).forEach((b) => b.addEventListener("click", () => payRefundDialog(b.dataset.rPay, Number(b.dataset.rAmt), after)));
    $$("[data-r-cancel]", root).forEach((b) => b.addEventListener("click", () => { if (confirm("Cancel this refund? Nothing will be owed.")) API.post(`/refunds/${b.dataset.rCancel}/cancel`, {}).then(() => after("Refund cancelled.")).catch(fail); }));
  }

  function riskCard(k, o) {
    const el = $("#op-risk"); if (!el) return;
    const past = Math.max(0, (k.orders || 0) - 1);
    const rate = k.successRate;
    const tone = k.blocked ? "bad" : rate != null && rate < 60 ? "bad" : rate != null && rate < 85 ? "mid" : "ok";
    const editable = can("customers", "edit");
    el.innerHTML = `<div class="risk risk--${tone}"><div><strong>${k.blocked ? "Blocked number" : k.allowed ? "On the allow list" : past ? `${past} earlier order${past > 1 ? "s" : ""}` : "First order from this number"}</strong>
      ${past ? `<span class="muted">${k.delivered || 0} delivered · ${k.returned || 0} returned · ${k.cancelled || 0} cancelled${rate != null ? ` · <span class="fig">${rate}%</span> received` : ""}</span>` : ""}</div>
      ${editable ? `<div class="dk-row">${k.blocked ? `<button class="btn btn--plain btn--sm" type="button" data-unblock>Unblock</button>` : `<button class="btn btn--plain btn--sm" type="button" data-block>Block</button>`}${k.allowed ? "" : `<button class="btn btn--plain btn--sm" type="button" data-allow>Allow</button>`}</div>` : ""}</div>`;
    const add = (list) => { const reason = prompt(list === "block" ? "Why block this number? (shown to your team)" : "Note (optional)", list === "block" ? "Fake orders" : "Trusted customer"); if (reason === null) return; API.post("/lists", { list, kind: "phone", value: o.phone, reason: reason || undefined }).then(() => { toast(list === "block" ? "Number blocked. It can't order from your website." : "Number added to the allow list."); rerender(); }).catch(fail); };
    $("[data-block]", el)?.addEventListener("click", () => add("block"));
    $("[data-allow]", el)?.addEventListener("click", () => add("allow"));
    $("[data-unblock]", el)?.addEventListener("click", async () => { try { const rows = await API.get(`/lists?list=block&q=${encodeURIComponent(o.phone.replace(/\D/g, "").slice(-10))}`); for (const x of rows) await API.del(`/lists/${x.id}`); toast("Unblocked."); rerender(); } catch (err) { fail(err); } });
  }

  function holdDialog(o) {
    const tomorrow = new Date(Date.now() + 86400000); tomorrow.setHours(11, 0, 0, 0);
    const d = modal(`Put order ${o.number} on hold`, `<form class="dk-form" id="hold-f">
      <div class="field"><label for="hold-r">Why</label><input id="hold-r" class="input" list="hold-list" required minlength="2" placeholder="Customer not answering"><datalist id="hold-list">${HOLD_REASONS.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
      <div class="picks">${HOLD_REASONS.slice(0, 4).map((x) => `<button class="chip" type="button" data-why="${esc(x)}">${esc(x)}</button>`).join("")}</div>
      <div class="field"><label for="hold-at">Look at it again</label><input id="hold-at" class="input" type="datetime-local" value="${localDT(tomorrow)}"><span class="field__help">It shows in the Follow up tab on that day</span></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Put on hold</button></div></form>`);
    $$("[data-why]", d.el).forEach((b) => b.addEventListener("click", () => { $("#hold-r").value = b.dataset.why; }));
    $("#hold-f").addEventListener("submit", async (e) => { e.preventDefault(); const at = $("#hold-at").value; try { await API.post(`/orders/${o.id}/hold`, { reason: $("#hold-r").value.trim(), followUpAt: at ? new Date(at).toISOString() : null }); d.close(); toast(`Order ${o.number} is on hold.`); rerender(); } catch (err) { fail(err); } });
  }
  function followUpDialog(o) {
    const at = o.followUpAt ? new Date(o.followUpAt) : (() => { const x = new Date(Date.now() + 86400000); x.setHours(11, 0, 0, 0); return x; })();
    const d = modal(`Follow up order ${o.number}`, `<form class="dk-form" id="fu-f">
      <div class="field"><label for="fu-at">When</label><input id="fu-at" class="input" type="datetime-local" required value="${localDT(at)}"></div>
      <div class="picks"><button class="chip" type="button" data-in="3">In 3 hours</button><button class="chip" type="button" data-in="24">Tomorrow</button><button class="chip" type="button" data-in="72">In 3 days</button></div>
      <div class="field"><label for="fu-n">Note</label><input id="fu-n" class="input" maxlength="300" placeholder="Call after office hours"></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Save</button>${o.followUpAt ? `<button class="btn btn--plain btn--sm" type="button" data-clear>Remove the follow-up</button>` : ""}</div></form>`);
    $$("[data-in]", d.el).forEach((b) => b.addEventListener("click", () => { $("#fu-at").value = localDT(Date.now() + Number(b.dataset.in) * 3600000); }));
    $("[data-clear]", d.el)?.addEventListener("click", () => API.patch(`/orders/${o.id}/follow-up`, { at: null }).then(() => { d.close(); rerender(); }).catch(fail));
    $("#fu-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.patch(`/orders/${o.id}/follow-up`, { at: new Date($("#fu-at").value).toISOString(), note: $("#fu-n").value.trim() || undefined }); d.close(); toast("Follow-up set."); rerender(); } catch (err) { fail(err); } });
  }
  function paymentDialog(o) {
    const d = modal(`Record a payment for order ${o.number}`, `<form class="dk-form" id="pay-f">
      <div class="two"><div class="field"><label for="pay-a">Amount ৳</label><input id="pay-a" class="input fig" inputmode="decimal" required value="${o.duePaisa / 100}"></div>
      <div class="field"><label for="pay-m">How</label><select id="pay-m" class="select">${["bkash", "nagad", "rocket", "cash", "bank", "card", "other"].map((x) => `<option value="${x}">${x === "bkash" ? "bKash" : x[0].toUpperCase() + x.slice(1)}</option>`).join("")}</select></div></div>
      <div class="field"><label for="pay-t">Transaction ID</label><input id="pay-t" class="input fig" placeholder="Optional"></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Record</button></div></form>`);
    $("#pay-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post(`/orders/${o.id}/payments`, { method: $("#pay-m").value, amount: Number($("#pay-a").value), transactionId: $("#pay-t").value.trim() || undefined }); d.close(); toast("Payment recorded."); rerender(); } catch (err) { fail(err); } });
  }
  async function adDialog(o) {
    let choices = [];
    if (can("reports") && flag("seeProfit")) choices = (await API.get("/reports/ads-sales").catch(() => ({ choices: [] }))).choices || [];
    const d = modal(`Which ad brought order ${o.number}?`, `<form class="dk-form" id="ad-f">
      <p class="muted">Orders from your website are tagged from the ad link automatically, and chat orders from the ad the customer tapped. Set it by hand for phone and walk-in orders.</p>
      <div class="field"><label for="ad-p">Ad platform</label><select id="ad-p" class="select"><option value="">Not from an ad</option>${Object.entries(AD_LABEL).map(([k, l]) => `<option value="${k}" ${o.ad && o.ad.provider === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field"><label for="ad-c">Campaign</label><input id="ad-c" class="input" list="ad-list" value="${esc(o.ad ? o.ad.campaignName || "" : "")}" placeholder="${choices.length ? "Pick or type the campaign" : "Campaign name"}"><datalist id="ad-list">${choices.map((c) => `<option value="${esc(c.campaignName)}" label="${esc(AD_LABEL[c.provider] || c.provider)}">`).join("")}</datalist></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Save</button></div></form>`);
    $("#ad-f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const provider = $("#ad-p").value, name = $("#ad-c").value.trim();
      const hit = choices.find((c) => c.campaignName === name && (!provider || c.provider === provider));
      try { await API.patch(`/orders/${o.id}/ad`, provider ? { provider, campaignName: name || null, campaignId: hit ? hit.campaignId : null } : null); d.close(); toast("Saved."); rerender(); } catch (err) { fail(err); }
    });
  }
  function refundDialog(o) {
    const owed = Math.max(0, o.paidPaisa - o.refunds.filter((f) => f.status !== "CANCELLED").reduce((n, f) => n + f.amountPaisa, 0));
    const d = modal(`Refund for order ${o.number}`, `<form class="dk-form" id="rf-f">
      <div class="two"><div class="field"><label for="rf-a">Amount ৳</label><input id="rf-a" class="input fig" inputmode="decimal" required value="${owed ? owed / 100 : ""}"></div>
      <div class="field"><label for="rf-m">Pay back by</label><select id="rf-m" class="select"><option value="">Decide later</option>${["bkash", "nagad", "rocket", "cash", "bank", "card", "store_credit"].map((x) => `<option value="${x}">${{ bkash: "bKash", store_credit: "Store credit" }[x] || x[0].toUpperCase() + x.slice(1)}</option>`).join("")}</select></div></div>
      <div class="field"><label for="rf-r">Reason</label><input id="rf-r" class="input" required minlength="2" list="rf-list" placeholder="Damaged product"><datalist id="rf-list"><option value="Damaged product"><option value="Wrong item sent"><option value="Customer returned it"><option value="Delivery charge paid twice"><option value="Order cancelled after payment"></datalist></div>
      <p class="muted">It goes on the Refund due list until you mark it paid.</p>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Add refund</button></div></form>`);
    $("#rf-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/refunds", { orderId: o.id, amount: Number($("#rf-a").value), reason: $("#rf-r").value.trim(), method: $("#rf-m").value || undefined }); d.close(); toast("Refund added to Refund due."); rerender(); } catch (err) { fail(err); } });
  }
  function payRefundDialog(id, amount, after) {
    const d = modal(`Pay back ${tkPlain(amount)}`, `<form class="dk-form" id="rp-f">
      <div class="field"><label for="rp-m">Paid by</label><select id="rp-m" class="select">${["bkash", "nagad", "rocket", "cash", "bank", "card", "store_credit"].map((x) => `<option value="${x}">${{ bkash: "bKash", store_credit: "Store credit" }[x] || x[0].toUpperCase() + x.slice(1)}</option>`).join("")}</select></div>
      <div class="field"><label for="rp-ref">Transaction ID</label><input id="rp-ref" class="input fig" placeholder="Optional"></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Mark paid</button></div></form>`);
    $("#rp-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post(`/refunds/${id}/pay`, { method: $("#rp-m").value, reference: $("#rp-ref").value.trim() || undefined }); d.close(); after("Refund paid."); } catch (err) { fail(err); } });
  }
  function exchangeDialog(o) {
    const products = (D().products || []);
    const st = { back: {}, out: [] };
    const d = modal(`Exchange for order ${o.number}`, `<form class="dk-form" id="ex-f">
      <h3 class="h-xs">What comes back</h3>
      <ul class="ex-lines">${o.items.map((i) => `<li><label class="check"><input type="checkbox" data-back="${i.id}">${esc(i.name)} <span class="muted">${tk(i.unitPricePaisa)} each</span></label><input class="input input--cell fig" type="number" min="1" max="${i.quantity}" value="${i.quantity}" data-back-q="${i.id}" aria-label="How many of ${esc(i.name)}"></li>`).join("")}</ul>
      <h3 class="h-xs">What goes out instead</h3>
      <div class="dk-row"><label class="visually-hidden" for="ex-p">Product</label><select id="ex-p" class="select select--sm"><option value="">Pick a product</option>${products.map((p) => `<option value="${p._id}">${esc(p.name)} (${p.stock} in stock)</option>`).join("")}</select><input id="ex-q" class="input input--cell fig" type="number" min="1" value="1" aria-label="Quantity"><button class="btn btn--quiet btn--sm" type="button" data-ex-add>Add</button></div>
      <ul class="ex-lines" id="ex-out"></ul>
      <div class="two"><div class="field"><label for="ex-dc">Delivery charge ৳</label><input id="ex-dc" class="input fig" inputmode="decimal" value="0"></div>
      <div class="field"><label for="ex-r">Reason</label><input id="ex-r" class="input" list="ex-list" placeholder="Wrong size"><datalist id="ex-list"><option value="Wrong size"><option value="Different colour"><option value="Damaged"><option value="Customer changed their mind"></datalist></div></div>
      <p class="ex-sum" id="ex-sum" aria-live="polite"></p>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Open exchange</button></div></form>`, { wide: true });
    const price = (id) => (products.find((p) => p._id === id) || {}).price || 0;
    const calc = () => {
      let back = 0;
      o.items.forEach((i) => { if ($(`[data-back="${i.id}"]`, d.el).checked) back += i.unitPricePaisa * Math.min(i.quantity, Number($(`[data-back-q="${i.id}"]`, d.el).value) || 1); });
      const out = st.out.reduce((n, l) => n + Math.round(price(l.productId) * 100) * l.quantity, 0);
      const dc = Math.round((Number($("#ex-dc").value) || 0) * 100);
      const diff = out - back;
      $("#ex-sum").innerHTML = `Back ${tk(back)} · Out ${tk(out)} · ${diff > 0 ? `customer pays <strong>${tk(diff + dc)}</strong>` : diff < 0 ? `refund <strong>${tk(-diff)}</strong>${dc ? `, customer pays delivery ${tk(dc)}` : ""}` : dc ? `customer pays delivery ${tk(dc)}` : "same price"}`;
    };
    const drawOut = () => { $("#ex-out").innerHTML = st.out.map((l, k) => { const p = products.find((x) => x._id === l.productId); return `<li><span>${l.quantity} × ${esc(p ? p.name : "Product")}</span><span class="fig">${tk(Math.round(price(l.productId) * 100) * l.quantity)}</span><button class="icon-btn" type="button" data-ex-rm="${k}" aria-label="Remove">${icon("i-x", 14)}</button></li>`; }).join(""); $$("[data-ex-rm]", d.el).forEach((b) => b.addEventListener("click", () => { st.out.splice(Number(b.dataset.exRm), 1); drawOut(); calc(); })); };
    $("[data-ex-add]", d.el).addEventListener("click", () => { const id = $("#ex-p").value; if (!id) { toast("Pick a product."); return; } st.out.push({ productId: id, quantity: Math.max(1, Number($("#ex-q").value) || 1) }); drawOut(); calc(); });
    d.el.addEventListener("input", calc); d.el.addEventListener("change", calc); calc();
    $("#ex-f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const returnItems = o.items.filter((i) => $(`[data-back="${i.id}"]`, d.el).checked).map((i) => ({ orderItemId: i.id, quantity: Math.min(i.quantity, Number($(`[data-back-q="${i.id}"]`, d.el).value) || 1) }));
      if (!returnItems.length && !st.out.length) { toast("Pick what comes back or what goes out."); return; }
      try {
        const x = await API.post(`/orders/${o.id}/exchanges`, { returnItems, newItems: st.out, reason: $("#ex-r").value.trim() || undefined, deliveryChargeTaka: Number($("#ex-dc").value) || 0 });
        d.close(); toast(`Exchange ${x.number} opened.${x.priceDiffPaisa < 0 ? " The difference is on Refund due." : ""}`); rerender();
      } catch (err) { fail(err); }
    });
  }

  /* ---------- refunds and exchanges, across all orders ---------- */
  SCREENS.refunds = async (r) => {
    const tab = r.id || "due";
    if (!$(".rf4", main())) loading("Loading refunds");
    let refunds, exchanges;
    try { [refunds, exchanges] = await Promise.all([API.get(`/refunds${tab === "due" ? "?status=DUE" : tab === "paid" ? "?status=PAID" : ""}`), API.get(`/exchanges${tab === "exchanges" ? "" : "?status=OPEN"}`)]); } catch (e) { fail(e); return; }
    if (stale("refunds")) return;
    const editable = can("orders", "edit");
    const after = (msg) => { if (msg) toast(msg); rerender(); };
    const showEx = tab === "exchanges";
    main().innerHTML = `<div class="page rf4">
      ${head("Refunds and exchanges", `${refunds.due.count ? `<strong>${tk(refunds.due.amountPaisa)}</strong> owed to ${refunds.due.count} customer${refunds.due.count > 1 ? "s" : ""}.` : "Nothing owed to customers right now."} Refunds come from returns, cancelled paid orders and exchanges for something cheaper.`)}
      ${tabsHtml([["due", "Refund due", refunds.due.count], ["paid", "Paid back"], ["exchanges", "Exchanges"]], tab, (k) => `#/refunds/${k}`)}
      ${showEx ? (exchanges.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Exchange</th><th>Order</th><th>Back / out</th><th>Status</th><th class="num">Difference</th>${editable ? "<th></th>" : ""}</tr></thead><tbody>${exchanges.map((x) => `<tr>
          <td class="fig">${x.number}<br><span class="muted">${esc(day(x.createdAt))}</span></td><td><a class="fig" href="#/orders/${x.orderNumber}">${x.orderNumber}</a><br>${esc(x.customer)}</td>
          <td>${(x.returnItems || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ") || "–"}<br><span class="muted">${(x.newItems || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ") || "–"}</span></td>
          <td><span class="chip">${X_STATUS[x.status]}</span></td><td class="num fig">${x.priceDiffPaisa ? (x.priceDiffPaisa > 0 ? "+" : "−") + tkPlain(Math.abs(x.priceDiffPaisa)) : "–"}</td>
          ${editable ? `<td>${X_NEXT[x.status] ? `<button class="btn btn--quiet btn--sm" type="button" data-x-next="${x.id}" data-x-to="${X_NEXT[x.status][0]}">${X_NEXT[x.status][1]}</button>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>` : empty("No exchanges", "Open an exchange from an order when a customer wants a different size or colour."))
        : refunds.items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Order</th><th>Customer</th><th>Reason</th><th class="num">Amount</th><th>Status</th>${editable ? "<th></th>" : ""}</tr></thead><tbody>${refunds.items.map((f) => `<tr>
          <td>${f.orderNumber ? `<a class="fig" href="#/orders/${f.orderNumber}">${f.orderNumber}</a>` : "–"}<br><span class="muted">${esc(day(f.createdAt))}</span></td><td>${esc(f.customer || "–")}${f.phone ? `<br><span class="muted fig">${esc(f.phone)}</span>` : ""}</td>
          <td>${esc(f.reason)}${f.status === "PAID" ? `<br><span class="muted">${esc(f.method || "")} ${f.reference ? esc(f.reference) : ""}, ${esc(day(f.paidAt))}</span>` : ""}</td><td class="num fig">${tk(f.amountPaisa)}</td>
          <td><span class="chip ${f.status === "DUE" ? "chip--warn" : f.status === "PAID" ? "chip--ok" : "chip--quiet"}">${R_STATUS[f.status]}</span></td>
          ${editable ? `<td>${f.status === "DUE" ? `<div class="dk-row dk-row--end"><button class="btn btn--quiet btn--sm" type="button" data-r-pay="${f.id}" data-r-amt="${f.amountPaisa}">Mark paid</button>${f.phone ? `<a class="btn btn--plain btn--sm" href="${waLink(f.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</div>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : empty(tab === "due" ? "No refunds due" : "No refunds paid yet", "When you owe a customer money it shows here until you pay it back.")}
    </div>`;
    bindAfterSale(main(), after);
  };

  /* =====================================================================
     INVENTORY with stock at each outlet and product costing
     ===================================================================== */
  const inv4 = { list: [], locs: [], q: "", sel: null };
  const COST_LINES = ["Product / fabric", "Making / tailoring", "Packaging", "Shipping in", "Printing / branding", "Other"];
  const levelsOf = (p, v) => { const own = (v || p).levels || {}; const split = Object.keys(p.levels || {}).length || (p.variants || []).some((x) => Object.keys(x.levels || {}).length); if (split) return own; const def = inv4.locs.find((l) => l.isDefault) || inv4.locs[0]; return def ? { [def.id]: (v || p).stock } : {}; };
  SCREENS.inventory = async (r) => {
    if (!$(".inv4", main())) loading("Loading products");
    try { [inv4.list, inv4.locs] = await Promise.all([API.get("/products"), API.get("/locations").catch(() => [])]); } catch (e) { fail(e); return; }
    if (stale("inventory")) return;
    inv4.sel = r.id === "new" ? "new" : inv4.list.find((p) => p.id === r.id) || null;
    drawInventory4();
  };
  function drawInventory4() {
    const q = inv4.q.toLowerCase(), profit = flag("seeProfit"), editable = can("products", "edit");
    const rows = inv4.list.filter((p) => !q || (p.name + p.sku + (p.barcode || "")).toLowerCase().includes(q));
    const value = inv4.list.reduce((n, p) => n + p.stock * (p.costPaisa || 0), 0);
    const noCost = inv4.list.filter((p) => p.active && !p.costPaisa).length;
    const multi = inv4.locs.length > 1;
    const p = inv4.sel === "new" ? { name: "", sku: "", barcode: "", pricePaisa: 0, costPaisa: 0, stock: 0, description: "", images: [], active: true, variants: [], levels: {}, costBreakdown: null } : inv4.sel;
    main().innerHTML = `<div class="page inv4">
      ${head("Inventory", `${inv4.list.length} products${multi ? ` across ${inv4.locs.length} outlets` : ""}.${profit ? ` Stock worth ${tk(value)} at cost.` : ""}${profit && noCost ? ` <strong>${noCost} have no cost price</strong>, so their profit is overstated.` : ""}`,
        `${can("products") ? `<a class="btn btn--quiet btn--sm" href="#/outlets">${icon("i-pin", 14)}Outlets and stock</a>` : ""}${editable ? `<a class="btn btn--sm" href="#/inventory/new">${icon("i-plus", 14)}Add product</a>` : ""}`)}
      <div class="orders">
        <div>
          <div class="list__filter inv-search">${icon("i-search", 16)}<label class="visually-hidden" for="inv-q">Search products</label><input id="inv-q" class="input" type="search" placeholder="Search by name, SKU or barcode" value="${esc(inv4.q)}"></div>
          <div class="table-wrap">${rows.length ? `<table class="table">
            <thead><tr><th scope="col">Product</th><th scope="col" class="num">Price</th>${profit ? `<th scope="col" class="num hide-sm">Cost</th><th scope="col" class="num hide-sm">Margin</th>` : ""}<th scope="col" class="num">Stock</th></tr></thead>
            <tbody>${rows.map((x) => { const margin = x.pricePaisa ? Math.round(((x.pricePaisa - (x.costPaisa || 0)) / x.pricePaisa) * 100) : 0; const lv = levelsOf(x); return `<tr data-href="#/inventory/${x.id}" ${inv4.sel && inv4.sel.id === x.id ? 'aria-selected="true"' : ""}>
              <td><a href="#/inventory/${x.id}">${esc(x.name)}</a><br><span class="muted fig">${esc(x.sku)}</span>${x.active ? "" : ` <span class="chip chip--quiet">Archived</span>`}${x.costBreakdown && x.costBreakdown.length ? ` <span class="chip chip--quiet" title="Cost worked out line by line">Costed</span>` : ""}</td>
              <td class="num fig">${tk(x.pricePaisa)}</td>
              ${profit ? `<td class="num fig hide-sm">${x.costPaisa ? tk(x.costPaisa) : `<span class="chip chip--warn">Not set</span>`}</td><td class="num fig hide-sm">${x.costPaisa ? `${margin}%` : "–"}</td>` : ""}
              <td class="num fig ${x.stock === 0 ? "warn" : x.lowStock ? "low" : ""}">${x.stock}${multi ? `<br><span class="muted inv4__lv">${inv4.locs.map((l) => `${esc(l.name.split(" ")[0])} ${lv[l.id] || 0}`).join(" · ")}</span>` : ""}</td></tr>`; }).join("")}</tbody></table>` : empty("No products", inv4.q ? "Nothing matches that search." : "Add your first product, or import them from a CSV in Import and export.")}</div>
        </div>
        <aside class="desk-panel inv-panel" aria-label="Product details">${p ? productForm4(p, editable) : empty("Pick a product", "Set its cost line by line so profit is right, give it a barcode for the scanner, and see its stock at every outlet.")}</aside>
      </div></div>`;
    onRows();
    const s = $("#inv-q"); s.addEventListener("input", U().debounce(() => { inv4.q = s.value; drawInventory4(); const n = $("#inv-q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200));
    if (p) bindProductForm4(p);
  }
  function productForm4(p, editable) {
    const isNew = !p.id, profit = flag("seeProfit");
    const lines = (p.costBreakdown || []).map((l) => ({ label: l.label, taka: l.amountPaisa / 100 }));
    const lv = levelsOf(p);
    const dis = editable ? "" : "disabled";
    return `<form class="inv-form" id="prod-form">
      <h2>${isNew ? "New product" : esc(p.name)}</h2>
      <div class="field"><label for="pf-name">Name</label><input id="pf-name" class="input" name="name" required value="${esc(p.name)}" ${dis}></div>
      <div class="two"><div class="field"><label for="pf-sku">SKU</label><input id="pf-sku" class="input" name="sku" required value="${esc(p.sku)}" ${dis}></div>
      <div class="field"><label for="pf-bar">Barcode</label><input id="pf-bar" class="input fig" name="barcode" value="${esc(p.barcode || "")}" placeholder="Scan it here" ${dis}></div></div>
      <div class="two"><div class="field"><label for="pf-price">Selling price ৳</label><input id="pf-price" class="input fig" name="price" inputmode="decimal" required value="${p.pricePaisa / 100}" ${dis}></div>
      ${profit ? `<div class="field"><label for="pf-cost">Cost price ৳</label><input id="pf-cost" class="input fig" name="cost" inputmode="decimal" value="${(p.costPaisa || 0) / 100}" ${lines.length ? "readonly" : ""} ${dis}><span class="field__help" id="pf-cost-help">${lines.length ? "Total of the cost lines below" : "What one unit costs you"}</span></div>` : ""}</div>
      ${profit ? `<fieldset class="costing"><legend>Cost breakdown <span class="muted">(optional)</span></legend>
        <p class="field__help">Write down what making or buying one unit costs, line by line. The cost price becomes their total.</p>
        <ul class="costing__lines" id="cost-lines">${lines.map((l, i) => costLine(l, i, dis)).join("")}</ul>
        ${editable ? `<div class="picks">${COST_LINES.map((c) => `<button class="chip" type="button" data-cost-add="${esc(c)}">${icon("i-plus", 12)}${esc(c)}</button>`).join("")}</div>` : ""}
        <p class="costing__sum" id="cost-sum" aria-live="polite"></p></fieldset>` : ""}
      ${isNew ? (inv4.locs.length ? `<fieldset class="costing"><legend>Opening stock</legend>${inv4.locs.map((l) => `<div class="loc-row"><label for="ol-${l.id}">${esc(l.name)}${l.isDefault ? ` <span class="muted">(main)</span>` : ""}</label><input id="ol-${l.id}" class="input input--cell fig" type="number" min="0" value="0" data-open-loc="${l.id}"></div>`).join("")}</fieldset>` : `<div class="field"><label for="pf-stock">Stock</label><input id="pf-stock" class="input fig" name="stock" inputmode="numeric" value="0"></div>`) : ""}
      <div class="field"><label for="pf-desc">Description</label><textarea id="pf-desc" class="textarea" name="description" rows="3" ${dis}>${esc(p.description || "")}</textarea></div>
      <div class="field"><label for="pf-img">Picture links</label><textarea id="pf-img" class="textarea" name="images" rows="2" placeholder="One https:// link per line" ${dis}>${esc((p.images || []).join("\n"))}</textarea></div>
      ${isNew ? "" : `<label class="check"><input type="checkbox" name="active" ${p.active ? "checked" : ""} ${dis}>Selling (untick to archive)</label>`}
      ${editable ? `<div class="page__actions"><button class="btn btn--sm" type="submit">${isNew ? "Add product" : "Save"}</button>${isNew ? `<a class="btn btn--plain btn--sm" href="#/inventory">Cancel</a>` : ""}</div>` : ""}
    </form>
    ${isNew ? "" : `<section class="inv-stock"><div class="section-head"><h3 class="h-sm">Stock: <span class="fig">${p.stock}</span></h3>${editable && inv4.locs.length > 1 ? `<button class="btn btn--plain btn--sm" type="button" data-transfer>${icon("i-swap", 14)}Move stock</button>` : ""}</div>
      ${p.variants.length ? `<div class="field"><label for="st-var">Option</label><select id="st-var" class="select select--sm"><option value="">The product itself</option>${p.variants.map((v) => `<option value="${v.id}">${esc(v.name)} (${v.stock})</option>`).join("")}</select></div>` : ""}
      <table class="table loc-table" id="loc-table"><thead><tr><th>Outlet</th><th class="num">Units</th>${editable ? `<th class="num">Change</th>` : ""}</tr></thead><tbody>${locRows(p, null, lv, editable)}</tbody></table>
      ${editable ? `<div class="field"><label for="st-why">Why</label><select id="st-why" class="select select--sm"><option>Goods received</option><option>Damaged</option><option>Counted, correcting</option><option>Returned by customer</option><option>Gift or sample</option></select></div>` : ""}
      <p><a class="linkish" href="#/outlets/moves?product=${p.id}">See every stock movement</a></p></section>`}`;
  }
  const costLine = (l, i, dis = "") => `<li data-line="${i}"><label class="visually-hidden" for="cl-l${i}">Cost item</label><input id="cl-l${i}" class="input" data-cl-label value="${esc(l.label)}" placeholder="What" ${dis}><label class="visually-hidden" for="cl-a${i}">Amount</label><input id="cl-a${i}" class="input input--cell fig" data-cl-amt inputmode="decimal" value="${l.taka || ""}" placeholder="৳" ${dis}>${dis ? "" : `<button class="icon-btn" type="button" data-cl-rm aria-label="Remove this line">${icon("i-x", 14)}</button>`}</li>`;
  const locRows = (p, v, lv, editable) => (inv4.locs.length ? inv4.locs : [{ id: "", name: "All stock" }]).map((l) => `<tr><td>${esc(l.name)}${l.isDefault ? ` <span class="muted">main</span>` : ""}</td><td class="num fig">${l.id ? lv[l.id] || 0 : (v || p).stock}</td>${editable ? `<td class="num"><span class="dk-row dk-row--end"><input class="input input--cell fig" data-adj-loc="${l.id}" inputmode="numeric" placeholder="+5 / −2" aria-label="Change at ${esc(l.name)}"><button class="btn btn--quiet btn--sm" type="button" data-adj-go="${l.id}">Update</button></span></td>` : ""}</tr>`).join("");
  function bindProductForm4(p) {
    const f = $("#prod-form"); if (!f) return;
    const list = $("#cost-lines");
    const total = () => $$("[data-cl-amt]", f).reduce((n, i) => n + (Number(i.value) || 0), 0);
    const refreshCost = () => {
      if (!list) return;
      const has = $$("li", list).length, t = total(), cost = $("#pf-cost");
      if (cost) { cost.readOnly = !!has; if (has) cost.value = Math.round(t * 100) / 100; $("#pf-cost-help").textContent = has ? "Total of the cost lines below" : "What one unit costs you"; }
      const price = Number($("#pf-price").value) || 0;
      $("#cost-sum").innerHTML = has ? `Cost <strong>${tk(t * 100)}</strong>${price ? ` · profit ${tk((price - t) * 100)} per unit (${price ? Math.round(((price - t) / price) * 100) : 0}%)` : ""}` : "";
    };
    const bindLines = () => $$("[data-cl-rm]", f).forEach((b) => (b.onclick = () => { b.closest("li").remove(); refreshCost(); }));
    $$("[data-cost-add]", f).forEach((b) => b.addEventListener("click", () => { list.insertAdjacentHTML("beforeend", costLine({ label: b.dataset.costAdd, taka: "" }, Date.now())); bindLines(); refreshCost(); $("li:last-child [data-cl-amt]", list).focus(); }));
    f.addEventListener("input", refreshCost); bindLines(); refreshCost();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = new FormData(f);
      const breakdown = list ? $$("li", list).map((li) => ({ label: $("[data-cl-label]", li).value.trim(), amountTaka: Number($("[data-cl-amt]", li).value) || 0 })).filter((l) => l.label) : null;
      const body = { name: d.get("name").trim(), sku: d.get("sku").trim(), barcode: (d.get("barcode") || "").trim() || null, priceTaka: Number(d.get("price")) || 0, description: (d.get("description") || "").trim() || undefined, images: (d.get("images") || "").split(/\s+/).filter((u) => /^https?:\/\//.test(u)) };
      if (list) { if (breakdown.length) body.costBreakdown = breakdown; else body.costTaka = Number(d.get("cost")) || 0; }
      try {
        if (!p.id) {
          const open = $$("[data-open-loc]", f).map((i) => ({ locationId: i.dataset.openLoc, quantity: Math.max(0, parseInt(i.value, 10) || 0) })).filter((x) => x.quantity > 0);
          const c = await API.post("/products", { ...body, ...(open.length ? { stockByLocation: open } : { stock: Number(d.get("stock")) || 0 }) });
          toast(`${c.name} added.`); location.hash = `#/inventory/${c.id}`;
        } else {
          if (list && !breakdown.length && (p.costBreakdown || []).length) body.costBreakdown = null;
          await API.patch(`/products/${p.id}`, { ...body, active: !!d.get("active") }); toast("Saved."); rerender();
        }
      } catch (err) { fail(err); }
    });
    if (!p.id) return;
    const varSel = $("#st-var");
    varSel?.addEventListener("change", () => { const v = p.variants.find((x) => x.id === varSel.value) || null; $("#loc-table tbody").innerHTML = locRows(p, v, levelsOf(p, v), can("products", "edit")); bindAdj(); });
    const bindAdj = () => $$("[data-adj-go]").forEach((b) => b.addEventListener("click", () => busy(b, async () => {
      const loc = b.dataset.adjGo, input = $(`[data-adj-loc="${loc}"]`), change = parseInt(String(input.value).replace("−", "-"), 10);
      if (!change) { toast("Type how many came in (+10) or went out (-2)."); return; }
      try {
        if (loc) await API.post("/stock/adjust", { productId: p.id, variantId: varSel && varSel.value ? varSel.value : null, locationId: loc, change, reason: $("#st-why").value });
        else await API.post(`/products/${p.id}/stock`, { change, reason: $("#st-why").value, variantId: varSel && varSel.value ? varSel.value : undefined });
        toast("Stock updated."); rerender();
      } catch (err) { fail(err); }
    })));
    bindAdj();
    $("[data-transfer]")?.addEventListener("click", () => transferDialog(p, varSel && varSel.value ? varSel.value : null));
  }
  function transferDialog(p, variantId, locs = inv4.locs) {
    const v = variantId ? p.variants.find((x) => x.id === variantId) : null;
    const lv = p.levels ? levelsOf(p, v) : p.lv || {};
    const from = locs.find((l) => (lv[l.id] || 0) > 0) || locs[0];
    const d = modal(`Move ${esc(v ? `${p.name} (${v.name})` : p.name)}`, `<form class="dk-form" id="tr-f">
      <div class="two"><div class="field"><label for="tr-from">From</label><select id="tr-from" class="select">${locs.map((l) => `<option value="${l.id}" ${from && l.id === from.id ? "selected" : ""}>${esc(l.name)} (${lv[l.id] || 0})</option>`).join("")}</select></div>
      <div class="field"><label for="tr-to">To</label><select id="tr-to" class="select">${locs.map((l) => `<option value="${l.id}" ${from && l.id !== from.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div></div>
      <div class="two"><div class="field"><label for="tr-q">How many</label><input id="tr-q" class="input fig" type="number" min="1" value="1" required></div><div class="field"><label for="tr-n">Note</label><input id="tr-n" class="input" placeholder="Optional"></div></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Move</button></div></form>`);
    $("#tr-f").addEventListener("submit", async (e) => {
      e.preventDefault(); const a = $("#tr-from").value, b = $("#tr-to").value;
      if (a === b) { toast("Pick two different outlets."); return; }
      try { await API.post("/stock/transfer", { productId: p.id || p.productId, variantId, from: a, to: b, quantity: Number($("#tr-q").value), note: $("#tr-n").value.trim() || undefined }); d.close(); toast("Stock moved."); rerender(); } catch (err) { fail(err); }
    });
  }

  /* ---------- outlets and the stock matrix ---------- */
  SCREENS.outlets = async (r) => {
    const tab = r.id === "moves" ? "moves" : "stock";
    if (!$(".out4", main())) loading("Loading outlets");
    let locs, mx, moves = [];
    try {
      [locs, mx] = await Promise.all([API.get("/locations"), API.get("/stock/matrix")]);
      if (tab === "moves") moves = await API.get(`/stock/moves?limit=200${r.q.get("product") ? `&productId=${r.q.get("product")}` : ""}${r.q.get("loc") ? `&locationId=${r.q.get("loc")}` : ""}`);
    } catch (e) { fail(e); return; }
    if (stale("outlets")) return;
    inv4.locs = locs;
    const editable = can("products", "edit"), profit = flag("seeProfit"), q = (r.q.get("q") || "").toLowerCase();
    const rows = mx.rows.filter((x) => !q || (x.name + x.sku).toLowerCase().includes(q));
    main().innerHTML = `<div class="page out4">
      ${head("Outlets and stock", "Every shop, warehouse and stall you sell from, and how many of each product sits where. Website and chat orders take stock from the main outlet first; the shop counter takes it from its own outlet.", editable ? `<button class="btn btn--sm" type="button" data-loc-new>${icon("i-plus", 14)}Add outlet</button>` : "")}
      <ul class="loc-cards">${locs.map((l) => `<li class="loc-card ${l.active === false ? "is-off" : ""}"><div class="loc-card__top">${icon(l.type === "warehouse" ? "i-box" : "i-store", 18)}<strong>${esc(l.name)}</strong>${l.isDefault ? `<span class="chip chip--ink">Main</span>` : ""}${l.active === false ? `<span class="chip chip--quiet">Closed</span>` : ""}</div>
        <p class="muted">${esc(l.type === "warehouse" ? "Warehouse" : "Outlet")}${l.address ? ` · ${esc(l.address)}` : ""}${l.phone ? ` · <span class="fig">${esc(l.phone)}</span>` : ""}</p>
        <p><span class="fig">${num(l.units)}</span> units${profit ? ` · worth ${tk(l.worthPaisa)}` : ""}</p>
        ${editable ? `<div class="dk-row"><button class="btn btn--plain btn--sm" type="button" data-loc-edit="${l.id}">Edit</button>${l.isDefault ? "" : `<button class="btn btn--plain btn--sm" type="button" data-loc-main="${l.id}">Make main</button>`}<a class="btn btn--plain btn--sm" href="#/outlets/moves?loc=${l.id}">History</a></div>` : ""}</li>`).join("")}</ul>
      ${tabsHtml([["stock", "Stock at each outlet"], ["moves", "Stock movements"]], tab, (k) => `#/outlets${k === "moves" ? "/moves" : ""}`)}
      ${tab === "stock" ? `<div class="list__filter inv-search">${icon("i-search", 16)}<label class="visually-hidden" for="mx-q">Search</label><input id="mx-q" class="input" type="search" placeholder="Search products" value="${esc(r.q.get("q") || "")}"></div>
        <div class="table-wrap"><table class="table mx"><thead><tr><th scope="col">Product</th>${locs.map((l) => `<th scope="col" class="num">${esc(l.name)}</th>`).join("")}<th scope="col" class="num">Total</th>${editable && locs.length > 1 ? "<th></th>" : ""}</tr></thead>
        <tbody>${rows.map((x, i) => `<tr><td>${esc(x.name)}<br><span class="muted fig">${esc(x.sku)}</span></td>${locs.map((l) => `<td class="num fig">${editable ? `<button class="mx__cell ${(x.levels[l.id] || 0) === 0 ? "is-zero" : ""}" type="button" data-mx="${i}" data-loc="${l.id}" title="Count or change at ${esc(l.name)}">${x.levels[l.id] || 0}</button>` : x.levels[l.id] || 0}</td>`).join("")}<td class="num fig"><strong>${x.total}</strong></td>${editable && locs.length > 1 ? `<td><button class="btn btn--plain btn--sm" type="button" data-mx-move="${i}">${icon("i-swap", 14)}Move</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : moves.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Product</th><th>Outlet</th><th>What</th><th class="num">Change</th><th class="hide-sm">By</th></tr></thead><tbody>${moves.map((mv) => `<tr><td class="muted">${esc(stamp(mv.at))}</td><td>${esc(mv.product)}</td><td>${esc(mv.location || "–")}</td><td>${esc(mv.label)}${mv.orderNumber ? ` <a class="fig" href="#/orders/${mv.orderNumber}">${mv.orderNumber}</a>` : ""}${mv.reason ? `<br><span class="muted">${esc(mv.reason)}</span>` : ""}</td><td class="num fig ${mv.change < 0 ? "is-loss" : "is-profit"}">${mv.change > 0 ? "+" : ""}${mv.change}</td><td class="hide-sm muted">${esc(mv.by || "")}</td></tr>`).join("")}</tbody></table></div>`
        : empty("No stock movements yet", "Sales, returns, transfers and counts show here.")}
    </div>`;
    $("#mx-q")?.addEventListener("input", U().debounce((e) => { location.hash = `#/outlets${e.target.value ? `?q=${encodeURIComponent(e.target.value)}` : ""}`; }, 400));
    $("[data-loc-new]")?.addEventListener("click", () => locationDialog());
    $$("[data-loc-edit]").forEach((b) => b.addEventListener("click", () => locationDialog(locs.find((l) => l.id === b.dataset.locEdit))));
    $$("[data-loc-main]").forEach((b) => b.addEventListener("click", () => API.patch(`/locations/${b.dataset.locMain}`, { isDefault: true }).then(() => { toast("Main outlet changed."); rerender(); }).catch(fail)));
    $$("[data-mx]").forEach((b) => b.addEventListener("click", () => countDialog(rows[Number(b.dataset.mx)], locs.find((l) => l.id === b.dataset.loc))));
    $$("[data-mx-move]").forEach((b) => b.addEventListener("click", () => { const x = rows[Number(b.dataset.mxMove)]; transferDialog({ productId: x.productId, name: x.name, lv: x.levels, variants: [] }, x.variantId, locs); }));
  };
  function countDialog(x, loc) {
    const have = x.levels[loc.id] || 0;
    const d = modal(`${esc(x.name)} at ${esc(loc.name)}`, `<form class="dk-form" id="ct-f">
      <p>Now: <strong class="fig">${have}</strong></p>
      <div class="seg" role="group" aria-label="How"><button type="button" data-how="count" aria-pressed="true">Set the counted number</button><button type="button" data-how="change" aria-pressed="false">Add or remove</button></div>
      <div class="field"><label for="ct-v" id="ct-l">Counted</label><input id="ct-v" class="input fig" type="number" value="${have}" required></div>
      <div class="field"><label for="ct-r">Why</label><input id="ct-r" class="input" list="ct-list" placeholder="Stock count"><datalist id="ct-list"><option value="Stock count"><option value="Goods received"><option value="Damaged"><option value="Lost"></datalist></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Save</button></div></form>`);
    let how = "count";
    $$("[data-how]", d.el).forEach((b) => b.addEventListener("click", () => { how = b.dataset.how; $$("[data-how]", d.el).forEach((x2) => x2.setAttribute("aria-pressed", String(x2 === b))); $("#ct-l").textContent = how === "count" ? "Counted" : "Change (+ or −)"; $("#ct-v").value = how === "count" ? have : ""; }));
    $("#ct-f").addEventListener("submit", async (e) => {
      e.preventDefault(); const v = parseInt($("#ct-v").value, 10); if (Number.isNaN(v)) return;
      try { await API.post("/stock/adjust", { productId: x.productId, variantId: x.variantId, locationId: loc.id, ...(how === "count" ? { count: Math.max(0, v) } : { change: v }), reason: $("#ct-r").value.trim() || undefined }); d.close(); toast("Stock saved."); rerender(); } catch (err) { fail(err); }
    });
  }
  function locationDialog(l) {
    const d = modal(l ? `Edit ${esc(l.name)}` : "Add an outlet", `<form class="dk-form" id="loc-f">
      <div class="field"><label for="lc-n">Name</label><input id="lc-n" class="input" required minlength="2" value="${esc(l ? l.name : "")}" placeholder="Dhanmondi outlet"></div>
      <div class="two"><div class="field"><label for="lc-t">Type</label><select id="lc-t" class="select"><option value="outlet" ${l && l.type === "warehouse" ? "" : "selected"}>Shop or outlet</option><option value="warehouse" ${l && l.type === "warehouse" ? "selected" : ""}>Warehouse</option></select></div>
      <div class="field"><label for="lc-p">Phone</label><input id="lc-p" class="input fig" value="${esc(l ? l.phone || "" : "")}"></div></div>
      <div class="field"><label for="lc-a">Address</label><input id="lc-a" class="input" value="${esc(l ? l.address || "" : "")}"></div>
      ${l ? `<label class="check"><input type="checkbox" id="lc-on" ${l.active === false ? "" : "checked"}>Open (untick if it closed)</label>` : ""}
      <div class="page__actions"><button class="btn btn--sm" type="submit">${l ? "Save" : "Add outlet"}</button>${l && !l.isDefault ? `<button class="btn btn--plain btn--sm" type="button" data-loc-del>Delete</button>` : ""}</div></form>`);
    $("[data-loc-del]", d.el)?.addEventListener("click", () => { if (confirm(`Delete ${l.name}? It must have no stock left.`)) API.del(`/locations/${l.id}`).then(() => { d.close(); toast("Outlet deleted."); rerender(); }).catch(fail); });
    $("#loc-f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { name: $("#lc-n").value.trim(), type: $("#lc-t").value, phone: $("#lc-p").value.trim() || (l ? null : undefined), address: $("#lc-a").value.trim() || (l ? null : undefined) };
      try { if (l) await API.patch(`/locations/${l.id}`, { ...body, active: $("#lc-on").checked }); else await API.post("/locations", body); d.close(); toast(l ? "Saved." : `${body.name} added. Give it stock from the table.`); rerender(); } catch (err) { fail(err); }
    });
  }

  /* =====================================================================
     INQUIRIES from customers and companies
     ===================================================================== */
  const INQ = { NEW: "New", IN_PROGRESS: "Working on it", QUOTED: "Quote sent", WON: "Won", LOST: "Lost" };
  SCREENS.inquiries = async (r) => {
    const st = r.q.get("s") || "", type = r.q.get("t") || "", q = r.q.get("q") || "";
    if (!$(".inq4", main())) loading("Loading inquiries");
    let data;
    try { const p = new URLSearchParams(); if (st) p.set("status", st); if (type) p.set("type", type); if (q) p.set("q", q); data = await API.get(`/inquiries?${p}`); } catch (e) { fail(e); return; }
    if (stale("inquiries")) return;
    const sel = data.items.find((i) => i.id === r.id) || null;
    const editable = can("inquiries", "edit");
    const link = (x = {}) => { const p = new URLSearchParams(); Object.entries({ s: st, t: type, q, ...x }).forEach(([k, v]) => v && p.set(k, v)); const t = p.toString(); return t ? "?" + t : ""; };
    const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
    main().innerHTML = `<div class="page inq4">
      ${head("Inquiries", "Questions and bulk or custom requests from customers and companies, from your website form, chats and calls. Reply, send a quote and track it to a sale.", editable ? `<button class="btn btn--sm" type="button" data-inq-new>${icon("i-plus", 14)}Add inquiry</button><button class="btn btn--plain btn--sm" type="button" data-inq-form>${icon("i-link", 14)}Form on your website</button>` : "")}
      ${tabsHtml([["", "All", total], ...Object.entries(INQ).map(([k, l]) => [k, l, data.counts[k] || 0])], st, (k) => `#/inquiries${link({ s: k })}`)}
      <div class="list__more orders__filters"><div class="seg" role="group" aria-label="Who">${[["", "Everyone"], ["customer", "Customers"], ["corporate", "Companies"]].map(([k, l]) => `<a href="#/inquiries${link({ t: k })}" role="button" aria-pressed="${type === k}">${l}</a>`).join("")}</div>
        <form id="inq-s" class="ord4__search">${icon("i-search", 16)}<label class="visually-hidden" for="inq-q">Search</label><input id="inq-q" class="input" type="search" placeholder="Name, company, phone or product" value="${esc(q)}"></form></div>
      <div class="orders">
        <div class="table-wrap">${data.items.length ? `<table class="table"><thead><tr><th>#</th><th>From</th><th>Wants</th><th>Status</th><th class="hide-sm">Received</th></tr></thead><tbody>${data.items.map((i) => `<tr data-href="#/inquiries/${i.id}${link()}" ${sel && sel.id === i.id ? 'aria-selected="true"' : ""}>
          <td class="fig">${i.number}</td><td><a href="#/inquiries/${i.id}${link()}">${esc(i.name)}</a>${i.company ? `<br><span class="muted">${esc(i.company)}</span>` : ""}${i.type === "corporate" ? ` <span class="chip chip--ink">Company</span>` : ""}</td>
          <td>${esc((i.products || i.message || "").slice(0, 70))}${i.quantity ? `<br><span class="muted">${num(i.quantity)} pcs${i.budgetPaisa ? ` · budget ${tkPlain(i.budgetPaisa)}` : ""}</span>` : ""}</td>
          <td><span class="chip ${i.status === "NEW" ? "chip--warn" : i.status === "WON" ? "chip--ok" : i.status === "LOST" ? "chip--quiet" : ""}">${INQ[i.status]}</span></td><td class="hide-sm muted">${esc(ago(i.createdAt))}</td></tr>`).join("")}</tbody></table>`
          : empty("No inquiries here", "Add an Inquiry form block to your website, or note one from a call or chat with Add inquiry.")}</div>
        <aside class="desk-panel" aria-label="Inquiry">${sel ? inquiryPanel(sel, editable) : empty("Pick an inquiry", "Everything they asked for, who is handling it, and the quote you sent.")}</aside>
      </div></div>`;
    onRows();
    $("#inq-s").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/inquiries${link({ q: $("#inq-q").value.trim() })}`; });
    $("[data-inq-new]")?.addEventListener("click", () => inquiryDialog());
    $("[data-inq-form]")?.addEventListener("click", async () => {
      const sites = await API.get("/sites").catch(() => []);
      const s = sites[0];
      modal("An inquiry form for your website", `<div class="dk-form"><p>Customers and companies can send you a detailed request from your website. It lands here and you get a notification.</p>
        ${s ? `<p>Ready-made page: <a href="${esc(s.url)}/inquiry" target="_blank" rel="noopener" class="fig">${esc(s.url.replace(/^https?:\/\//, ""))}/inquiry ${icon("i-ext", 12)}</a></p><p class="muted">Or add the <strong>Inquiry form</strong> block to any page in the website builder: choose whether it asks for company, quantity, budget and date.</p>${can("website") ? `<p><a class="btn btn--quiet btn--sm" href="#/website">Open the website builder</a></p>` : ""}` : `<p class="muted">Make your website first in Website. Every site gets an inquiry page.</p>`}</div>`);
    });
    if (sel) bindInquiry(sel);
  };
  function inquiryPanel(i, editable) {
    const team = D().teamMembers || [];
    return `<div class="op"><div class="op__head"><h2>Inquiry <span class="fig">${i.number}</span></h2><span class="chip">${i.type === "corporate" ? "Company" : "Customer"}</span></div>
      <dl class="facts">
        <dt>Name</dt><dd>${esc(i.name)}${i.company ? `<br>${esc(i.company)}` : ""}</dd>
        ${i.phone ? `<dt>Phone</dt><dd><a class="fig" href="tel:${esc(i.phone)}">${esc(i.phone)}</a></dd>` : ""}${i.email ? `<dt>Email</dt><dd><a href="mailto:${esc(i.email)}">${esc(i.email)}</a></dd>` : ""}
        ${i.products ? `<dt>Products</dt><dd>${esc(i.products)}</dd>` : ""}${i.quantity ? `<dt>Quantity</dt><dd class="fig">${num(i.quantity)}</dd>` : ""}
        ${i.budgetPaisa ? `<dt>Budget</dt><dd class="fig">${tk(i.budgetPaisa)}</dd>` : ""}${i.neededBy ? `<dt>Needed by</dt><dd>${esc(day(i.neededBy))}</dd>` : ""}
        <dt>From</dt><dd>${esc({ website: "Website form", chat: "Chat", phone: "Phone call", manual: "Added by hand", email: "Email" }[i.source] || i.source)}, ${esc(stamp(i.createdAt))}</dd>
      </dl>
      <blockquote class="inq-msg">${esc(i.message)}</blockquote>
      ${i.details && Object.keys(i.details).length ? `<dl class="facts">${Object.entries(i.details).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
      ${editable ? `<form class="dk-form" id="inq-f">
        <div class="two"><div class="field"><label for="iq-s">Status</label><select id="iq-s" class="select">${Object.entries(INQ).map(([k, l]) => `<option value="${k}" ${i.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label for="iq-a">Handled by</label><select id="iq-a" class="select"><option value="">Nobody yet</option>${team.map((t) => `<option value="${t.id}" ${i.assigneeId === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div></div>
        <div class="field"><label for="iq-q">Quote ৳</label><input id="iq-q" class="input fig" inputmode="decimal" value="${i.quoteAmountPaisa != null ? i.quoteAmountPaisa / 100 : ""}" placeholder="What you offered"></div>
        <div class="field"><label for="iq-n">Notes</label><textarea id="iq-n" class="textarea" rows="3" placeholder="What you discussed">${esc(i.notes || "")}</textarea></div>
        <div class="page__actions"><button class="btn btn--sm" type="submit">Save</button>${i.phone ? `<a class="btn btn--quiet btn--sm" href="${waLink(i.phone, `Hi ${i.name.split(" ")[0]}, thanks for your inquiry #${i.number}. `)}" target="_blank" rel="noopener">WhatsApp</a>${window.SCREENS.dial && can("calls", "edit") ? `<button class="btn btn--plain btn--sm" type="button" data-iq-call>${icon("i-phone", 14)}Call</button>` : ""}` : ""}<button class="btn btn--plain btn--sm" type="button" data-iq-del>Delete</button></div>
      </form>` : `<p>Status: ${INQ[i.status]}${i.assignee ? `, handled by ${esc(i.assignee)}` : ""}</p>`}
    </div>`;
  }
  function bindInquiry(i) {
    $("#inq-f")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const qv = $("#iq-q").value.trim();
      try { await API.patch(`/inquiries/${i.id}`, { status: $("#iq-s").value, assigneeId: $("#iq-a").value || null, quoteTaka: qv === "" ? null : Number(qv), notes: $("#iq-n").value.trim() || null }); toast("Saved."); rerender(); } catch (err) { fail(err); }
    });
    $("[data-iq-call]")?.addEventListener("click", () => window.SCREENS.dial(i.phone, i.contactId, i.name));
    $("[data-iq-del]")?.addEventListener("click", () => { if (confirm(`Delete inquiry ${i.number}?`)) API.del(`/inquiries/${i.id}`).then(() => { location.hash = "#/inquiries"; }).catch(fail); });
  }
  function inquiryDialog() {
    const d = modal("Add an inquiry", `<form class="dk-form" id="inqn-f">
      <div class="seg" role="group" aria-label="From"><button type="button" data-it="customer" aria-pressed="true">A customer</button><button type="button" data-it="corporate" aria-pressed="false">A company</button></div>
      <div class="two"><div class="field"><label for="in-n">Name</label><input id="in-n" class="input" required></div><div class="field" id="in-co-w" hidden><label for="in-co">Company</label><input id="in-co" class="input"></div></div>
      <div class="two"><div class="field"><label for="in-p">Phone</label><input id="in-p" class="input fig" inputmode="tel"></div><div class="field"><label for="in-e">Email</label><input id="in-e" class="input" type="email"></div></div>
      <div class="field"><label for="in-pr">Products they want</label><input id="in-pr" class="input" placeholder="200 printed T-shirts"></div>
      <div class="two"><div class="field"><label for="in-q">Quantity</label><input id="in-q" class="input fig" type="number" min="1"></div><div class="field"><label for="in-b">Budget ৳</label><input id="in-b" class="input fig" inputmode="decimal"></div></div>
      <div class="two"><div class="field"><label for="in-d">Needed by</label><input id="in-d" class="input" type="date"></div><div class="field"><label for="in-s">Came from</label><select id="in-s" class="select"><option value="phone">Phone call</option><option value="chat">Chat</option><option value="email">Email</option><option value="manual">Other</option></select></div></div>
      <div class="field"><label for="in-m">Details</label><textarea id="in-m" class="textarea" rows="3" required minlength="2" placeholder="What exactly they asked for"></textarea></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Add inquiry</button></div></form>`, { wide: true });
    let type = "customer";
    $$("[data-it]", d.el).forEach((b) => b.addEventListener("click", () => { type = b.dataset.it; $$("[data-it]", d.el).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); $("#in-co-w").hidden = type !== "corporate"; }));
    $("#inqn-f").addEventListener("submit", async (e) => {
      e.preventDefault(); const v = (id) => $(id).value.trim() || undefined;
      try {
        const inq = await API.post("/inquiries", { type, name: v("#in-n"), company: v("#in-co"), phone: v("#in-p"), email: v("#in-e"), products: v("#in-pr"), quantity: Number($("#in-q").value) || undefined, budgetTaka: Number($("#in-b").value) || undefined, neededBy: v("#in-d"), message: v("#in-m"), source: $("#in-s").value });
        d.close(); toast(`Inquiry ${inq.number} added.`); location.hash = `#/inquiries/${inq.id}`;
      } catch (err) { fail(err); }
    });
  }

  /* =====================================================================
     ABANDONED CARTS
     ===================================================================== */
  const CART = { OPEN: "Left", REMINDED: "Reminded", RECOVERED: "Ordered", LOST: "Lost" };
  SCREENS.carts = async (r) => {
    const st = r.q.get("s") || "";
    if (!$(".cart4", main())) loading("Loading carts");
    let data; try { data = await API.get(`/carts${st ? `?status=${st}` : ""}`); } catch (e) { fail(e); return; }
    if (stale("carts")) return;
    const editable = can("carts", "edit");
    const c = data.counts, v = data.value;
    const done = (c.RECOVERED || 0), tried = done + (c.REMINDED || 0) + (c.LOST || 0);
    main().innerHTML = `<div class="page cart4">
      ${head("Abandoned carts", "People who filled their cart and phone number on your website but didn't place the order. Send them a reminder with a link that refills their cart.")}
      <dl class="kpis"><div><dt>Left in carts</dt><dd class="fig">${num(c.OPEN || 0)}</dd><span class="muted">${tk(v.OPEN || 0)}</span></div><div><dt>Reminded</dt><dd class="fig">${num(c.REMINDED || 0)}</dd></div><div><dt>Came back and ordered</dt><dd class="fig">${num(done)}</dd><span class="muted">${tk(v.RECOVERED || 0)}${tried ? ` · ${Math.round((done / tried) * 100)}% of those contacted` : ""}</span></div><div><dt>Lost</dt><dd class="fig">${num(c.LOST || 0)}</dd></div></dl>
      ${tabsHtml([["", "All"], ...Object.entries(CART).map(([k, l]) => [k, l, c[k] || 0])], st, (k) => `#/carts${k ? `?s=${k}` : ""}`)}
      <div class="table-wrap">${data.items.length ? `<table class="table"><thead><tr><th>Customer</th><th>Cart</th><th class="num">Value</th><th>Status</th><th class="hide-sm">Last seen</th>${editable ? "<th></th>" : ""}</tr></thead><tbody>${data.items.map((k) => `<tr>
        <td>${esc(k.name || "No name")}<br><span class="muted fig">${esc(k.phone || k.email || "")}</span></td>
        <td>${(k.items || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ")}</td><td class="num fig">${tk(k.subtotalPaisa)}</td>
        <td><span class="chip ${k.status === "RECOVERED" ? "chip--ok" : k.status === "LOST" ? "chip--quiet" : k.status === "OPEN" ? "chip--warn" : ""}">${CART[k.status]}</span>${k.orderNumber ? ` <a class="fig" href="#/orders/${k.orderNumber}">${k.orderNumber}</a>` : ""}</td>
        <td class="hide-sm muted">${esc(ago(k.lastActivityAt))}${k.remindedAt ? `<br>reminded ${esc(ago(k.remindedAt))}` : ""}</td>
        ${editable ? `<td><div class="dk-row dk-row--end">${k.status !== "RECOVERED" && k.phone ? `<button class="btn btn--quiet btn--sm" type="button" data-remind="${k.id}">${k.status === "REMINDED" ? "Remind again" : "Send reminder"}</button>` : ""}${["OPEN", "REMINDED"].includes(k.status) ? `<button class="btn btn--plain btn--sm" type="button" data-lost="${k.id}">Lost</button>` : ""}</div></td>` : ""}</tr>`).join("")}</tbody></table>`
        : empty("No abandoned carts", "When someone types their phone at checkout and leaves, the cart shows here after 30 minutes.")}</div></div>`;
    $$("[data-remind]").forEach((b) => b.addEventListener("click", () => busy(b, async () => {
      try {
        const res = await API.post(`/carts/${b.dataset.remind}/remind`, {});
        const d = modal("Reminder", `<div class="dk-form"><div class="field"><label for="rm-t">Message</label><textarea id="rm-t" class="textarea" rows="5">${esc(res.message)}</textarea></div>
          <div class="page__actions">${res.whatsapp ? `<a class="btn btn--sm" id="rm-wa" href="${esc(res.whatsapp)}" target="_blank" rel="noopener">Open WhatsApp</a>` : ""}<button class="btn btn--quiet btn--sm" type="button" data-copy>Copy</button></div></div>`);
        $("#rm-t", d.el).addEventListener("input", (e) => { const a = $("#rm-wa", d.el); if (a) a.href = waLink(res.phone, e.target.value); });
        $("[data-copy]", d.el).addEventListener("click", () => navigator.clipboard?.writeText($("#rm-t", d.el).value).then(() => toast("Copied.")));
        d.el.addEventListener("close", rerender);
      } catch (err) { fail(err); }
    })));
    $$("[data-lost]").forEach((b) => b.addEventListener("click", () => API.patch(`/carts/${b.dataset.lost}`, { status: "LOST" }).then(rerender).catch(fail)));
  };

  /* =====================================================================
     REVIEWS
     ===================================================================== */
  const stars = (n) => `<span class="stars" aria-label="${n} out of 5">${"★".repeat(n)}<span class="stars__off">${"★".repeat(5 - n)}</span></span>`;
  SCREENS.reviews = async (r) => {
    const st = r.q.get("s") || "PENDING";
    if (!$(".rev4", main())) loading("Loading reviews");
    let data, settings;
    try { [data, settings] = await Promise.all([API.get(`/reviews?status=${st}`), API.get("/settings")]); } catch (e) { fail(e); return; }
    if (stale("reviews")) return;
    const editable = can("products", "edit"), rs = settings.reviews;
    main().innerHTML = `<div class="page rev4">
      ${head("Reviews", `${data.average ? `Average ${stars(Math.round(data.average))} <span class="fig">${data.average}</span> from ${num(data.counts.APPROVED || 0)} published reviews. ` : ""}Customers review products on your website. ${rs.autoApprove ? "New reviews go live straight away." : "You check new reviews before they go live."}`,
        editable ? `<button class="btn btn--quiet btn--sm" type="button" data-rev-add>${icon("i-plus", 14)}Add a review</button>` : "")}
      ${can("settings", "edit") ? `<div class="rev4__set"><label class="check"><input type="checkbox" data-rs="enabled" ${rs.enabled ? "checked" : ""}>Show reviews on the website</label><label class="check"><input type="checkbox" data-rs="autoApprove" ${rs.autoApprove ? "checked" : ""}>Publish without checking</label><label class="check"><input type="checkbox" data-rs="verifiedOnly" ${rs.verifiedOnly ? "checked" : ""}>Only buyers who received the product</label></div>` : ""}
      ${tabsHtml([["PENDING", "To check", data.counts.PENDING || 0], ["APPROVED", "Published", data.counts.APPROVED || 0], ["HIDDEN", "Hidden", data.counts.HIDDEN || 0]], st, (k) => `#/reviews?s=${k}`)}
      ${data.items.length ? `<ul class="rev-list">${data.items.map((x) => `<li class="rev"><div class="rev__top">${stars(x.rating)}<strong>${esc(x.name)}</strong>${x.verified ? `<span class="chip chip--ok">${icon("i-check", 12)}Bought it</span>` : ""}<span class="muted">${esc(x.productName)} · ${esc(ago(x.createdAt))}</span></div>
        ${x.text ? `<p>${esc(x.text)}</p>` : ""}
        ${editable ? `<div class="field"><label class="visually-hidden" for="rr-${x.id}">Your reply</label><textarea id="rr-${x.id}" class="textarea" rows="1" placeholder="Reply in public (optional)" data-reply="${x.id}">${esc(x.reply || "")}</textarea></div>
        <div class="dk-row">${x.status !== "APPROVED" ? `<button class="btn btn--sm" type="button" data-rv="${x.id}" data-to="APPROVED">Publish</button>` : ""}${x.status !== "HIDDEN" ? `<button class="btn btn--quiet btn--sm" type="button" data-rv="${x.id}" data-to="HIDDEN">Hide</button>` : ""}<button class="btn btn--plain btn--sm" type="button" data-rv-save="${x.id}">Save reply</button><button class="btn btn--plain btn--sm" type="button" data-rv-del="${x.id}">Delete</button></div>` : x.reply ? `<p class="muted">You replied: ${esc(x.reply)}</p>` : ""}</li>`).join("")}</ul>`
        : empty(st === "PENDING" ? "Nothing to check" : "No reviews here", "Reviews from your website's product pages show up here.")}</div>`;
    $$("[data-rs]").forEach((c) => c.addEventListener("change", () => API.patch("/settings/reviews", { [c.dataset.rs]: c.checked }).then(() => toast("Saved.")).catch(fail)));
    $$("[data-rv]").forEach((b) => b.addEventListener("click", () => API.patch(`/reviews/${b.dataset.rv}`, { status: b.dataset.to, reply: $(`[data-reply="${b.dataset.rv}"]`).value.trim() || null }).then(() => { toast(b.dataset.to === "APPROVED" ? "Published." : "Hidden."); rerender(); }).catch(fail)));
    $$("[data-rv-save]").forEach((b) => b.addEventListener("click", () => API.patch(`/reviews/${b.dataset.rvSave}`, { reply: $(`[data-reply="${b.dataset.rvSave}"]`).value.trim() || null }).then(() => toast("Reply saved.")).catch(fail)));
    $$("[data-rv-del]").forEach((b) => b.addEventListener("click", () => { if (confirm("Delete this review?")) API.del(`/reviews/${b.dataset.rvDel}`).then(rerender).catch(fail); }));
    $("[data-rev-add]")?.addEventListener("click", () => {
      const d = modal("Add a review", `<form class="dk-form" id="ra-f"><p class="muted">For reviews customers sent you by message or in person. It is published straight away.</p>
        <div class="field"><label for="ra-p">Product</label><select id="ra-p" class="select" required>${(D().products || []).map((p) => `<option value="${p._id}">${esc(p.name)}</option>`).join("")}</select></div>
        <div class="two"><div class="field"><label for="ra-n">Name</label><input id="ra-n" class="input" required></div><div class="field"><label for="ra-r">Stars</label><select id="ra-r" class="select">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} ★</option>`).join("")}</select></div></div>
        <div class="field"><label for="ra-t">Review</label><textarea id="ra-t" class="textarea" rows="3"></textarea></div>
        <div class="page__actions"><button class="btn btn--sm" type="submit">Add</button></div></form>`);
      $("#ra-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/reviews", { productId: $("#ra-p").value, name: $("#ra-n").value.trim(), rating: Number($("#ra-r").value), text: $("#ra-t").value.trim() || undefined }); d.close(); toast("Review added."); location.hash = "#/reviews?s=APPROVED"; } catch (err) { fail(err); } });
    });
  };

  /* =====================================================================
     CHECKOUT AND BLOCKING: checkout rules, block and allow lists, print sizes, voice transcription
     ===================================================================== */
  SCREENS.checkout = async (r) => {
    const tab = r.id || "rules";
    if (!$(".co4", main())) loading("Loading settings");
    let s, lists = [];
    try { [s, lists] = await Promise.all([API.get("/settings"), tab === "lists" ? API.get(`/lists${r.q.get("q") ? `?q=${encodeURIComponent(r.q.get("q"))}` : ""}`).catch(() => []) : Promise.resolve([])]); } catch (e) { fail(e); return; }
    if (stale("checkout")) return;
    const editable = can("settings", "edit");
    const c = s.checkout, dis = editable ? "" : "disabled";
    const sw = (key, label, help, on) => `<label class="check check--block"><input type="checkbox" data-k="${key}" ${on ? "checked" : ""} ${dis}><span><strong>${label}</strong>${help ? `<span class="field__help">${help}</span>` : ""}</span></label>`;
    let body = "";
    if (tab === "rules") body = `<form class="dk-form co4__form" id="co-f">
      <section class="side-block"><h2 class="h-sm">Taking orders</h2>
        ${sw("paused", "Pause website checkout", "Visitors can browse but not order. Use it during holidays or when stock runs out.", c.paused)}
        <div class="field"><label for="co-pm">Message while paused</label><input id="co-pm" class="input" data-k="pausedMessage" value="${esc(c.pausedMessage)}" ${dis}></div>
        ${sw("cod", "Cash on delivery", "", c.cod)}${sw("online", "Online payment (bKash, card…)", "Needs a payment gateway in Couriers and payments", c.online)}
        <div class="two"><div class="field"><label for="co-min">Smallest order ৳</label><input id="co-min" class="input fig" data-k="minOrderTaka" inputmode="decimal" value="${c.minOrderPaisa / 100}" ${dis}><span class="field__help">0 for no minimum</span></div>
        <div class="field"><label for="co-ns">New website orders start as</label><select id="co-ns" class="select" data-k="newOrderStatus" ${dis}>${["UNPROCESSED", "PENDING", "CONFIRMED"].map((k) => `<option value="${k}" ${c.newOrderStatus === k ? "selected" : ""}>${ST[k]}</option>`).join("")}</select></div></div>
        ${sw("askEmail", "Ask for an email at checkout", "", c.askEmail)}</section>
      <section class="side-block"><h2 class="h-sm">Fake and repeat orders</h2>
        <div class="two"><div class="field"><label for="co-bc">Block after this many cancelled orders</label><input id="co-bc" class="input fig" type="number" min="0" max="50" data-k="blockAfterCancels" value="${c.blockAfterCancels}" ${dis}><span class="field__help">0 to turn off</span></div>
        <div class="field"><label for="co-br">…or this many returned parcels</label><input id="co-br" class="input fig" type="number" min="0" max="50" data-k="blockAfterReturns" value="${c.blockAfterReturns}" ${dis}></div></div>
        <div class="field"><label for="co-dh">Flag a repeat order from the same phone within (hours)</label><input id="co-dh" class="input fig" type="number" min="0" max="720" data-k="duplicateHours" value="${c.duplicateHours}" ${dis}><span class="field__help">It shows in Orders → Duplicates so you don't ship twice. 0 to turn off.</span></div>
        ${sw("allowListOnly", "Only numbers on the allow list may order", "For wholesale or members-only shops", c.allowListOnly)}
        <div class="field"><label for="co-bm">What a blocked customer sees</label><input id="co-bm" class="input" data-k="blockedMessage" value="${esc(c.blockedMessage)}" ${dis}></div></section>
      ${editable ? `<div class="page__actions"><button class="btn btn--sm" type="submit">Save</button></div>` : ""}</form>`;
    else if (tab === "lists") body = `<div class="co4__lists">
      ${can("customers", "edit") ? `<form class="dk-row co4__add" id="ls-f"><select id="ls-l" class="select select--sm" aria-label="List"><option value="block">Block</option><option value="allow">Allow</option></select><select id="ls-k" class="select select--sm" aria-label="Kind"><option value="phone">Phone</option><option value="email">Email</option><option value="ip">IP address</option></select><input id="ls-v" class="input" required placeholder="01712345678" aria-label="Value"><input id="ls-r" class="input" placeholder="Why (optional)" aria-label="Reason"><button class="btn btn--sm" type="submit">Add</button></form>` : ""}
      <form class="dk-row" id="ls-check"><label class="visually-hidden" for="lc-ph">Check a number</label><input id="lc-ph" class="input fig" placeholder="Check a phone number's history" inputmode="tel"><button class="btn btn--quiet btn--sm" type="submit">Check</button><span id="lc-out" aria-live="polite"></span></form>
      ${lists.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>List</th><th>Number or address</th><th>Why</th><th class="hide-sm">Added</th>${can("customers", "edit") ? "<th></th>" : ""}</tr></thead><tbody>${lists.map((x) => `<tr><td><span class="chip ${x.list === "block" ? "chip--warn" : "chip--ok"}">${x.list === "block" ? "Blocked" : "Allowed"}</span></td><td class="fig">${esc(x.value)}${x.name ? `<br><span class="muted">${esc(x.name)}</span>` : ""}</td><td>${esc(x.reason || "")}</td><td class="hide-sm muted">${esc(day(x.createdAt))}</td>${can("customers", "edit") ? `<td><button class="btn btn--plain btn--sm" type="button" data-ls-del="${x.id}">Remove</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : empty("Nobody blocked or allowed", "Block numbers that send fake orders or never take their parcel. They see your message instead of the order form. Numbers are also blocked automatically after the cancels and returns you set.")}</div>`;
    else if (tab === "print") { const p = s.print; body = `<form class="dk-form co4__form" id="pr-f"><section class="side-block"><h2 class="h-sm">Invoices and labels</h2>
        <div class="field"><label for="pr-s">Paper size</label><select id="pr-s" class="select" data-k="defaultSize" ${dis}>${s.meta.printSizes.map((z) => `<option value="${z.key}" ${p.defaultSize === z.key ? "selected" : ""}>${esc(z.label)}</option>`).join("")}</select><span class="field__help">You can pick another size each time you print</span></div>
        ${sw("showLogo", "Show the logo", "", p.showLogo)}<div class="field"><label for="pr-l">Logo link</label><input id="pr-l" class="input" data-k="logoUrl" value="${esc(p.logoUrl)}" placeholder="https://…" ${dis}></div>
        ${sw("showBarcode", "Print a barcode with the order number", "Scan it when packing or at pickup", p.showBarcode)}${sw("showPrices", "Show prices", "Untick for gift orders and labels", p.showPrices)}
        <div class="field"><label for="pr-f2">Footer</label><input id="pr-f2" class="input" data-k="footer" value="${esc(p.footer)}" ${dis}></div></section>
        <div class="page__actions">${editable ? `<button class="btn btn--sm" type="submit">Save</button>` : ""}<button class="btn btn--quiet btn--sm" type="button" data-pr-try>${icon("i-print", 14)}Preview with the latest order</button></div></form>`; }
    else if (tab === "voice") { const t = s.transcribe; const prov = D().transcriber; body = `<form class="dk-form co4__form" id="vo-f"><section class="side-block"><h2 class="h-sm">Voice messages</h2>
        <p>${prov === "demo" ? `${icon("i-alert", 14)} No speech-to-text key is set, so transcripts are samples. Add <code>OPENAI_API_KEY</code> or <code>DEEPGRAM_API_KEY</code> to the backend's .env for real ones.` : `Transcripts come from ${prov === "openai" ? "OpenAI" : "Deepgram"}.`}</p>
        ${sw("auto", "Transcribe every voice message as it arrives", "Otherwise press Transcribe under a voice message. The AI reply reads the transcript too.", t.auto)}
        <div class="field"><label for="vo-l">Customers mostly speak</label><select id="vo-l" class="select" data-k="language" ${dis}>${[["bn", "Bangla"], ["en", "English"], ["hi", "Hindi"], ["auto", "Detect it"]].map(([k, l]) => `<option value="${k}" ${t.language === k ? "selected" : ""}>${l}</option>`).join("")}</select></div></section>
        ${editable ? `<div class="page__actions"><button class="btn btn--sm" type="submit">Save</button></div>` : ""}</form>`; }
    main().innerHTML = `<div class="page co4">
      ${head("Checkout and blocking", "How your website takes orders, who can't order, invoice and label sizes, and voice message transcripts.")}
      ${tabsHtml([["rules", "Checkout rules"], ["lists", "Block and allow lists"], ["print", "Printing"], ["voice", "Voice messages"]], tab, (k) => `#/checkout/${k}`)}
      ${body}</div>`;
    const collect = (form) => { const out = {}; $$("[data-k]", form).forEach((el) => { const k = el.dataset.k; out[k] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value; }); return out; };
    const save = (section, form, map = (x) => x) => form?.addEventListener("submit", async (e) => { e.preventDefault(); try { await API.patch(`/settings/${section}`, map(collect(form))); toast("Saved."); } catch (err) { fail(err); } });
    save("checkout", $("#co-f"), (x) => { const { minOrderTaka, ...rest } = x; return { ...rest, minOrderPaisa: Math.round((Number(minOrderTaka) || 0) * 100) }; });
    save("print", $("#pr-f")); save("transcribe", $("#vo-f"));
    $("[data-pr-try]")?.addEventListener("click", async () => { try { const o = await API.get("/orders?limit=1"); if (!o.items[0]) { toast("Make an order first."); return; } API.openHtml(`/orders/print?ids=${o.items[0].id}&size=${$("#pr-s").value}&auto=0`); } catch (err) { fail(err); } });
    $("#ls-f")?.addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/lists", { list: $("#ls-l").value, kind: $("#ls-k").value, value: $("#ls-v").value.trim(), reason: $("#ls-r").value.trim() || undefined }); toast("Added."); rerender(); } catch (err) { fail(err); } });
    $$("[data-ls-del]").forEach((b) => b.addEventListener("click", () => API.del(`/lists/${b.dataset.lsDel}`).then(rerender).catch(fail)));
    $("#ls-check")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const ph = $("#lc-ph").value.trim(); if (!ph) return;
      try { const k = await API.get(`/lists/check?phone=${encodeURIComponent(ph)}`); $("#lc-out").innerHTML = k.orders ? `${k.blocked ? `<span class="chip chip--warn">Blocked</span> ` : k.allowed ? `<span class="chip chip--ok">Allowed</span> ` : ""}${k.orders} orders: ${k.delivered} delivered, ${k.returned} returned, ${k.cancelled} cancelled${k.successRate != null ? ` (<span class="fig">${k.successRate}%</span> received)` : ""}` : `${k.blocked ? `<span class="chip chip--warn">Blocked</span> ` : ""}No orders from this number yet.`; } catch (err) { fail(err); }
    });
  };

  /* =====================================================================
     IMPORT AND EXPORT
     ===================================================================== */
  const EXPORTS = [
    ["orders", "Orders", "One row per order: customer, phone, address, status, payment, courier, totals, ad"],
    ["order-items", "Order items", "One row per item sold, with cost and profit"],
    ["customers", "Customers", "Name, phone, email, address, orders, money spent, tags"],
    ["products", "Products", "SKU, price, cost, stock at each outlet. Can be imported back"],
    ["inquiries", "Inquiries", "Every request from customers and companies"],
    ["refunds", "Refunds", "Money owed and paid back to customers"],
    ["stock-moves", "Stock movements", "Every sale, return, transfer and count, by outlet"],
  ];
  SCREENS.data = async (r) => {
    const tab = r.id || "export";
    const canExport = flag("export"), canImport = can("data", "edit");
    const today = isoDay(new Date()), monthAgo = isoDay(Date.now() - 30 * 86400000);
    main().innerHTML = `<div class="page data4">
      ${head("Import and export", "Bring orders in from your old website or another shop system, and download everything you have here as spreadsheets.")}
      ${tabsHtml([["export", "Download data"], ["import", "Import orders"], ["products", "Import products"]], tab, (k) => `#/data/${k}`)}
      ${tab === "export" ? (canExport ? `<div class="dk-row data4__range"><label for="ex-from">From</label><input id="ex-from" class="input" type="date" value="${monthAgo}"><label for="ex-to">to</label><input id="ex-to" class="input" type="date" value="${today}"><label class="check"><input type="checkbox" id="ex-all">Everything, any date</label></div>
        <ul class="exp-cards">${EXPORTS.map(([k, l, h]) => `<li class="exp-card"><div><strong>${l}</strong><p class="muted">${h}</p></div><button class="btn btn--quiet btn--sm" type="button" data-exp="${k}">${icon("i-down", 14)}CSV</button></li>`).join("")}
          ${D().role === "OWNER" || D().role === "ADMIN" ? `<li class="exp-card exp-card--all"><div><strong>Full backup</strong><p class="muted">Everything in one file (JSON): customers, orders, products, stock, settings. No passwords or API keys.</p></div><button class="btn btn--sm" type="button" data-backup>${icon("i-down", 14)}Download</button></li>` : ""}</ul>
        <p class="muted">CSV files open in Excel and Google Sheets. Bangla text is kept.</p>` : empty("Downloading needs permission", "Ask the owner to tick “Download data” for your login."))
      : tab === "import" ? (canImport ? `<form class="dk-form data4__imp" id="imp-f">
          <p>Export the orders from your old store as CSV, then drop the file here. <strong>WooCommerce</strong> and <strong>Shopify</strong> exports are read as they are; any other CSV works if it has columns like order number, name, phone, address, product or SKU, quantity and price.</p>
          <label class="drop" id="imp-drop"><input type="file" id="imp-file" accept=".csv,text/csv" hidden>${icon("i-up", 20)}<span id="imp-name">Choose a CSV file or drop it here</span></label>
          <div class="two"><div class="field"><label for="imp-fmt">The file is from</label><select id="imp-fmt" class="select"><option value="auto">Find out from the columns</option><option value="woocommerce">WooCommerce</option><option value="shopify">Shopify</option><option value="generic">Something else</option></select></div>
          <label class="check check--block"><input type="checkbox" id="imp-stock"><span><strong>Take the items out of stock</strong><span class="field__help">Only for orders not yet sent. Old, delivered orders shouldn't change today's stock.</span></span></label></div>
          <div class="page__actions"><button class="btn btn--quiet btn--sm" type="submit" data-mode="dry">Check the file</button><button class="btn btn--sm" type="button" data-imp-go disabled>Import</button></div>
          <div id="imp-out" aria-live="polite"></div></form>` : empty("Importing needs permission", "Ask the owner for edit access to Import and export."))
      : canImport && can("products", "edit") ? `<form class="dk-form data4__imp" id="pimp-f"><p>A CSV with columns <code>sku</code>, <code>name</code>, <code>price</code>, and optionally <code>cost</code>, <code>stock</code>, <code>barcode</code>. Add a column per outlet like <code>stock: Dhanmondi outlet</code> to set stock there. Existing SKUs are updated.</p>
          <label class="drop"><input type="file" id="pimp-file" accept=".csv,text/csv" hidden>${icon("i-up", 20)}<span id="pimp-name">Choose a CSV file</span></label>
          <div class="page__actions"><button class="btn btn--sm" type="submit">Import products</button>${canExport ? `<button class="btn btn--plain btn--sm" type="button" data-exp="products">Download the current products as a template</button>` : ""}</div><div id="pimp-out" aria-live="polite"></div></form>` : empty("Importing products needs permission", "Ask the owner for edit access to Products and Import and export.")}
    </div>`;
    $$("[data-exp]").forEach((b) => b.addEventListener("click", () => busy(b, async () => {
      const all = $("#ex-all") && $("#ex-all").checked, from = $("#ex-from") ? $("#ex-from").value : "", to = $("#ex-to") ? $("#ex-to").value : "";
      const qs = !all && from && to && b.dataset.exp !== "products" ? `?from=${from}&to=${to}T23:59:59` : "";
      try { await saveFile(`/export/${b.dataset.exp}${qs}`, `${b.dataset.exp}-${today}.csv`); toast("Downloaded."); } catch (err) { fail(err); }
    })));
    $("[data-backup]")?.addEventListener("click", (e) => busy(e.currentTarget, async () => { try { await saveFile("/export/backup", `backup-${today}.json`); toast("Backup downloaded. Keep it somewhere safe."); } catch (err) { fail(err); } }));
    // order import
    let csv = null;
    const read = (file, nameEl) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => { nameEl.textContent = `${file.name} (${Math.round(file.size / 1024)} KB)`; res(String(fr.result)); }; fr.onerror = rej; fr.readAsText(file); });
    const drop = $("#imp-drop");
    if (drop) {
      const take = async (file) => { if (!file) return; csv = await read(file, $("#imp-name")); $("[data-imp-go]").disabled = true; $("#imp-out").innerHTML = ""; };
      $("#imp-file").addEventListener("change", (e) => take(e.target.files[0]));
      drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
      drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
      drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); take(e.dataTransfer.files[0]); });
      const run = async (dryRun, btn) => busy(btn, async () => {
        if (!csv) { toast("Choose the CSV file first."); return; }
        try {
          const res = await API.post("/import/orders", { csv, format: $("#imp-fmt").value, takeStock: $("#imp-stock").checked, dryRun });
          $("#imp-out").innerHTML = importResult(res, dryRun);
          $("[data-imp-go]").disabled = !dryRun || !(res.orders - res.skipped.length - res.errors.length > 0);
          if (!dryRun) { csv = null; toast(`${res.created} orders imported.`); }
        } catch (err) { fail(err); }
      });
      $("#imp-f").addEventListener("submit", (e) => { e.preventDefault(); run(true, e.submitter); });
      $("[data-imp-go]").addEventListener("click", (e) => run(false, e.currentTarget));
    }
    // product import
    let pcsv = null;
    $("#pimp-file")?.addEventListener("change", async (e) => { pcsv = await read(e.target.files[0], $("#pimp-name")); });
    $("#pimp-f")?.addEventListener("submit", (e) => { e.preventDefault(); busy(e.submitter, async () => { if (!pcsv) { toast("Choose the CSV file first."); return; } try { const res = await API.post("/products/import", { csv: pcsv }); $("#pimp-out").innerHTML = `<div class="alert alert--ok">${icon("i-check", 16)}<div><strong>${res.created} added, ${res.updated} updated.</strong>${res.errors && res.errors.length ? `<p>${res.errors.slice(0, 5).map(esc).join("<br>")}</p>` : ""}</div></div>`; } catch (err) { fail(err); } }); });
  };
  function importResult(res, dry) {
    const ok = res.orders - res.skipped.length - res.errors.length;
    return `<div class="imp-res"><p><strong>${dry ? `${ok} of ${res.orders} orders can be imported` : `${res.created} orders imported`}</strong> <span class="muted">(read as ${esc(res.format)})</span></p>
      ${res.unmatchedSkus.length ? `<div class="alert">${icon("i-alert", 16)}<div><strong>${res.unmatchedSkus.length} products not found here</strong><p>They are imported by name without linking to Inventory, so stock and profit skip them: ${res.unmatchedSkus.slice(0, 8).map(esc).join(", ")}${res.unmatchedSkus.length > 8 ? "…" : ""}. Add products with the same SKU first to link them.</p></div></div>` : ""}
      ${res.skipped.length ? `<details><summary>${res.skipped.length} skipped</summary><ul>${res.skipped.slice(0, 30).map((x) => `<li><span class="fig">${esc(x.ref)}</span>: ${esc(x.reason)}</li>`).join("")}</ul></details>` : ""}
      ${res.errors.length ? `<details open><summary>${res.errors.length} with problems</summary><ul>${res.errors.slice(0, 30).map((x) => `<li><span class="fig">${esc(x.ref)}</span>: ${esc(x.error)}</li>`).join("")}</ul></details>` : ""}
      ${res.preview && res.preview.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th class="num">Total</th><th>Status</th><th>Date</th></tr></thead><tbody>${res.preview.slice(0, 20).map((p) => `<tr><td class="fig">${esc(p.ref)}</td><td>${esc(p.customer)}<br><span class="muted fig">${esc(p.phone)}</span></td><td>${esc(p.items)}</td><td class="num fig">${tk(p.totalPaisa)}</td><td>${stChip(p.status)}</td><td class="muted">${esc(day(p.date))}</td></tr>`).join("")}</tbody></table></div>${res.preview.length > 20 ? `<p class="muted">and ${res.preview.length - 20} more</p>` : ""}` : ""}</div>`;
  }

  /* =====================================================================
     USERS AND PERMISSIONS
     ===================================================================== */
  const LV = [["none", "Hidden"], ["view", "View"], ["edit", "Full"]];
  const users4 = { meta: null };
  SCREENS.users = async (r) => {
    if (!$(".usr4", main())) loading("Loading users");
    let list;
    try { [list, users4.meta] = await Promise.all([API.get("/users"), users4.meta ? Promise.resolve(users4.meta) : API.get("/users/permissions/meta")]); } catch (e) { fail(e); return; }
    if (stale("users")) return;
    const sel = r.id === "new" ? "new" : list.find((u) => u.userId === r.id) || null;
    const editable = can("users", "edit");
    const presetName = (u) => u.role === "OWNER" ? "Owner" : (users4.meta.presets.find((p) => p.key === u.preset) || {}).label || (u.custom ? "Custom" : { ADMIN: "Admin", AGENT: "Agent", VIEWER: "Viewer" }[u.role]);
    main().innerHTML = `<div class="page usr4">
      ${head("Users and permissions", "Give each person their own login and decide what they can see and do: customer care only answers chats, a content poster only makes posts, a manager runs the shop.", editable ? `<a class="btn btn--sm" href="#/users/new">${icon("i-plus", 14)}Add a user</a>` : "")}
      <div class="orders">
        <div class="table-wrap"><table class="table"><thead><tr><th>Person</th><th>Access</th><th class="hide-sm">Last active</th></tr></thead><tbody>${list.map((u) => `<tr data-href="#/users/${u.userId}" ${sel && sel.userId === u.userId ? 'aria-selected="true"' : ""} class="${u.active ? "" : "is-dim"}">
          <td><span class="avatar avatar--sm" aria-hidden="true">${esc(u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase())}</span> <a href="#/users/${u.userId}">${esc(u.name)}</a>${u.isMe ? ` <span class="muted">(you)</span>` : ""}<br><span class="muted">${esc(u.title || u.email)}</span></td>
          <td><span class="chip ${u.role === "OWNER" ? "chip--ink" : ""}">${esc(presetName(u))}</span>${u.active ? "" : ` <span class="chip chip--warn">Paused</span>`}<br><span class="muted usr4__sum">${accessSummary(u.permissions)}</span></td>
          <td class="hide-sm muted">${u.lastSeenAt ? esc(ago(u.lastSeenAt)) : "Never"}</td></tr>`).join("")}</tbody></table></div>
        <aside class="desk-panel usr4__panel" aria-label="User">${sel === "new" ? userForm(null) : sel ? userForm(sel) : `<div class="empty"><h2>Pick a person</h2><p>Change what they can open, pause their login, or set a new password.</p></div>
          <dl class="facts"><dt>Hidden</dt><dd>The page is gone from their menu and the server refuses it</dd><dt>View</dt><dd>They can open and read it</dd><dt>Full</dt><dd>They can also add, change, send and publish</dd></dl>`}</aside>
      </div></div>`;
    onRows();
    if (sel) bindUserForm(sel === "new" ? null : sel);
  };
  function accessSummary(p) {
    if (!p) return "";
    const m = users4.meta.modules, full = m.filter((x) => p.modules[x.key] === "edit"), view = m.filter((x) => p.modules[x.key] === "view");
    if (full.length === m.length) return "Everything";
    const names = (xs) => xs.slice(0, 3).map((x) => x.label.split(" ")[0]).join(", ") + (xs.length > 3 ? ` +${xs.length - 3}` : "");
    return [full.length ? `Full: ${names(full)}` : "", view.length ? `View: ${names(view)}` : ""].filter(Boolean).join(" · ") || "Nothing";
  }
  function userForm(u) {
    const meta = users4.meta, isNew = !u, locked = u && (u.role === "OWNER" || u.isMe);
    const perms = u ? u.permissions : (meta.presets.find((p) => p.key === "care") || meta.presets[0]).permissions;
    const groups = [...new Set(meta.modules.map((m) => m.group))];
    const ownerOnly = D().role !== "OWNER";
    return `<form class="dk-form usr4__form" id="usr-f">
      <h2>${isNew ? "Add a user" : esc(u.name)}</h2>
      ${locked ? `<p class="muted">${u.role === "OWNER" ? "The owner always has full access." : "You can't change your own access. Ask the owner."}</p>` : ""}
      ${isNew ? `<div class="two"><div class="field"><label for="u-n">Name</label><input id="u-n" class="input" required minlength="2"></div><div class="field"><label for="u-t">Job title</label><input id="u-t" class="input" placeholder="Customer care"></div></div>
        <div class="two"><div class="field"><label for="u-e">Email (to sign in)</label><input id="u-e" class="input" type="email" required></div><div class="field"><label for="u-p">Phone</label><input id="u-p" class="input fig" inputmode="tel"></div></div>
        <div class="field"><label for="u-pw">Password</label><div class="dk-row"><input id="u-pw" class="input fig" minlength="8" required autocomplete="new-password"><button class="btn btn--plain btn--sm" type="button" data-gen>Make one</button></div><span class="field__help">Give it to them in person. They can't see it again here.</span></div>`
        : `<div class="field"><label for="u-t">Job title</label><input id="u-t" class="input" value="${esc(u.title || "")}" ${locked ? "disabled" : ""}></div><p class="muted">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ""} · since ${esc(day(u.since))}</p>`}
      ${locked ? "" : `<fieldset class="presets"><legend>Start from</legend><div class="preset-grid">${meta.presets.map((p) => `<button class="preset ${u && u.preset === p.key ? "is-on" : ""}" type="button" data-preset="${p.key}" ${p.role === "ADMIN" && ownerOnly ? "disabled title=\"Only the owner can give admin access\"" : ""}><strong>${esc(p.label)}</strong><span>${esc(p.help)}</span></button>`).join("")}</div></fieldset>`}
      <fieldset class="perm"><legend>What they can open</legend>
        ${groups.map((g) => `<div class="perm__group"><h3 class="h-xs">${esc(g)}</h3>${meta.modules.filter((m) => m.group === g).map((m) => `<div class="perm__row"><div><strong>${esc(m.label)}</strong><span class="muted">${esc(m.help)}</span></div>
          <div class="seg seg--sm" role="radiogroup" aria-label="${esc(m.label)}">${LV.map(([k, l]) => `<button type="button" role="radio" data-mod="${m.key}" data-lv="${k}" aria-checked="${(perms.modules[m.key] || "none") === k}" aria-pressed="${(perms.modules[m.key] || "none") === k}" ${locked ? "disabled" : ""}>${l}</button>`).join("")}</div></div>`).join("")}</div>`).join("")}
      </fieldset>
      <fieldset class="perm"><legend>Also</legend>${meta.flags.map((f) => `<label class="check check--block"><input type="checkbox" data-flag="${f.key}" ${perms.flags[f.key] ? "checked" : ""} ${locked ? "disabled" : ""}><span><strong>${esc(f.label)}</strong><span class="field__help">${esc(f.help)}</span></span></label>`).join("")}</fieldset>
      ${locked ? "" : `<div class="page__actions"><button class="btn btn--sm" type="submit">${isNew ? "Add user" : "Save access"}</button>${isNew ? `<a class="btn btn--plain btn--sm" href="#/users">Cancel</a>` : ""}</div>`}
      ${!isNew && !locked ? `<div class="usr4__more"><label class="check"><input type="checkbox" id="u-active" ${u.active ? "checked" : ""}>Can sign in (untick to pause the login)</label>
        <div class="dk-row"><button class="btn btn--quiet btn--sm" type="button" data-pw>Set a new password</button>${u.custom ? `<button class="btn btn--plain btn--sm" type="button" data-default>Back to the role's default access</button>` : ""}<button class="btn btn--plain btn--sm" type="button" data-remove>Remove from the business</button></div></div>` : ""}
    </form>`;
  }
  function bindUserForm(u) {
    const f = $("#usr-f"); if (!f) return;
    const meta = users4.meta;
    let preset = u ? u.preset : "care";
    const paint = (p) => { meta.modules.forEach((m) => $$(`[data-mod="${m.key}"]`, f).forEach((b) => { const on = (p.modules[m.key] || "none") === b.dataset.lv; b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-pressed", String(on)); })); meta.flags.forEach((fl) => { const c = $(`[data-flag="${fl.key}"]`, f); if (c) c.checked = !!p.flags[fl.key]; }); };
    const current = () => ({ modules: Object.fromEntries(meta.modules.map((m) => [m.key, ($(`[data-mod="${m.key}"][aria-checked="true"]`, f) || {}).dataset?.lv || "none"])), flags: Object.fromEntries(meta.flags.map((fl) => [fl.key, !!($(`[data-flag="${fl.key}"]`, f) || {}).checked])) });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    $$("[data-preset]", f).forEach((b) => b.addEventListener("click", () => { preset = b.dataset.preset; const p = meta.presets.find((x) => x.key === preset); paint(p.permissions); $$("[data-preset]", f).forEach((x) => x.classList.toggle("is-on", x === b)); }));
    $$("[data-mod]", f).forEach((b) => b.addEventListener("click", () => { $$(`[data-mod="${b.dataset.mod}"]`, f).forEach((x) => { const on = x === b; x.setAttribute("aria-checked", String(on)); x.setAttribute("aria-pressed", String(on)); }); preset = null; $$("[data-preset]", f).forEach((x) => x.classList.remove("is-on")); }));
    $$("[data-flag]", f).forEach((c) => c.addEventListener("change", () => { preset = null; $$("[data-preset]", f).forEach((x) => x.classList.remove("is-on")); }));
    $("[data-gen]", f)?.addEventListener("click", () => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; const pw = Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => a[n % a.length]).join(""); $("#u-pw").value = pw; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const perms = current(), p = preset ? meta.presets.find((x) => x.key === preset) : null;
      const access = p && same(p.permissions, perms) ? { preset: p.key } : { permissions: perms };
      try {
        if (!u) {
          const made = await API.post("/users", { name: $("#u-n").value.trim(), email: $("#u-e").value.trim(), phone: $("#u-p").value.trim() || undefined, password: $("#u-pw").value, title: $("#u-t").value.trim() || undefined, ...access });
          const pw = $("#u-pw").value;
          modal(`${esc(made.name)} can sign in now`, `<div class="dk-form"><p>Give them these details:</p><dl class="facts"><dt>Address</dt><dd class="fig">${esc(location.origin + location.pathname)}</dd><dt>Email</dt><dd class="fig">${esc(made.email)}</dd><dt>Password</dt><dd class="fig">${made.existing ? "Their existing password" : esc(pw)}</dd></dl><button class="btn btn--quiet btn--sm" type="button" data-copy>Copy</button></div>`).el.querySelector("[data-copy]").addEventListener("click", () => navigator.clipboard?.writeText(`${location.origin + location.pathname}\n${made.email}\n${made.existing ? "" : pw}`).then(() => toast("Copied.")));
          location.hash = `#/users/${made.userId}`;
        } else {
          await API.patch(`/users/${u.userId}`, { title: $("#u-t").value.trim() || null, ...access });
          toast(`${u.name}'s access saved. It applies on their next click.`); rerender();
        }
      } catch (err) { fail(err); }
    });
    if (!u) return;
    $("#u-active")?.addEventListener("change", (e) => API.patch(`/users/${u.userId}`, { active: e.target.checked }).then(() => { toast(e.target.checked ? `${u.name} can sign in again.` : `${u.name}'s login is paused.`); rerender(); }).catch(fail));
    $("[data-default]", f)?.addEventListener("click", () => API.patch(`/users/${u.userId}`, { permissions: null }).then(() => { toast("Back to the role's default access."); rerender(); }).catch(fail));
    $("[data-pw]", f)?.addEventListener("click", () => {
      const d = modal(`New password for ${esc(u.name)}`, `<form class="dk-form" id="pw-f"><div class="field"><label for="pw-n">New password</label><input id="pw-n" class="input fig" minlength="8" required autocomplete="new-password"></div><p class="muted">They are signed out everywhere and use the new one next time.</p><div class="page__actions"><button class="btn btn--sm" type="submit">Set password</button></div></form>`);
      $("#pw-f").addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post(`/users/${u.userId}/password`, { password: $("#pw-n").value }); d.close(); toast("Password changed."); } catch (err) { fail(err); } });
    });
    $("[data-remove]", f)?.addEventListener("click", () => { if (confirm(`Remove ${u.name}? They can't sign in to this business any more. Their chats become unassigned.`)) API.del(`/users/${u.userId}`).then(() => { toast("Removed."); location.hash = "#/users"; }).catch(fail); });
  }

  /* =====================================================================
     REPORTS: ads against sales
     ===================================================================== */
  const baseReports = SCREENS.reports;
  const reportTabs = (cur) => `<div class="tabs rep-tabs" role="tablist"><a class="tab" role="tab" href="#/reports" aria-selected="${cur === "pl"}">Profit and loss</a>${flag("seeProfit") ? `<a class="tab" role="tab" href="#/reports/ads" aria-selected="${cur === "ads"}">Ads against sales</a>` : ""}</div>`;
  SCREENS.reports = async (r) => {
    if (r.id === "ads") return adsSales(r);
    if (baseReports) await baseReports(r);
    if (stale("reports")) return;
    const h = $(".page__head", main()); if (h && !$(".rep-tabs", main())) h.insertAdjacentHTML("afterend", reportTabs("pl"));
  };
  const PROV = { meta: "Meta", tiktok: "TikTok", google: "Google", other: "Other" };
  async function adsSales(r) {
    const now = new Date(), first = isoDay(new Date(now.getFullYear(), now.getMonth(), 1));
    const from = r.q.get("from") || first, to = r.q.get("to") || isoDay(now);
    if (!$(".ads4", main())) loading("Matching ads with sales");
    let a; try { a = await API.get(`/reports/ads-sales?from=${from}&to=${to}`); } catch (e) { if (!stale("reports")) main().innerHTML = `<div class="page">${empty("Ads against sales needs access to profit", esc(e.message))}</div>`; return; }
    if (stale("reports")) return;
    const T = a.totals, cur = a.currency;
    const M = (v) => (v == null ? "–" : tk(v));
    const x = (v) => (v == null ? "–" : `${v.toFixed(2)}×`);
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1), lastEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const ranges = [["This month", first, isoDay(now)], ["Last month", isoDay(lastMonth), isoDay(lastEnd)], ["Last 7 days", isoDay(Date.now() - 6 * 86400000), isoDay(now)], ["Last 30 days", isoDay(Date.now() - 29 * 86400000), isoDay(now)]];
    const maxDay = Math.max(1, ...a.daily.map((d) => Math.max(d.spendMinor || 0, d.adRevenuePaisa || 0)));
    main().innerHTML = `<div class="page ads4">
      ${head("Profit and loss", "What your ads cost against the orders they actually brought, delivered and returned: not what the ad platform claims.")}
      ${reportTabs("ads")}
      <div class="dk-row ads4__range">${ranges.map(([l, f, t]) => `<a class="chip ${f === from && t === to ? "chip--ink" : ""}" href="#/reports/ads?from=${f}&to=${t}">${l}</a>`).join("")}<form id="ads-r" class="dk-row"><input id="ads-f" class="input" type="date" value="${from}" aria-label="From"><input id="ads-t" class="input" type="date" value="${to}" aria-label="To"><button class="btn btn--quiet btn--sm" type="submit">Show</button></form></div>
      <dl class="kpis">
        <div><dt>Ad spend</dt><dd class="fig">${M(T.spendMinor)}</dd>${T.otherCurrencySpend.length ? `<span class="muted">+ ${T.otherCurrencySpend.map((o) => `${(o.spendMinor / 100).toLocaleString("en-IN")} ${esc(o.currency)} on ${PROV[o.provider] || o.provider}`).join(", ")}</span>` : ""}</div>
        <div><dt>Orders from ads</dt><dd class="fig">${num(T.adOrders)}</dd><span class="muted">${T.adSharePct}% of sales · ${num(T.platformConversions)} the platforms counted</span></div>
        <div><dt>Sales from ads</dt><dd class="fig">${M(T.adRevenuePaisa)}</dd><span class="muted">cost per order ${M(T.costPerOrderMinor)}</span></div>
        <div><dt>Real return on ad spend</dt><dd class="fig">${x(T.roas)}</dd><span class="muted">all sales ÷ spend ${x(T.blendedRoas)}</span></div>
        <div><dt>Profit after ads</dt><dd class="fig ${T.profitAfterAdsPaisa < 0 ? "is-loss" : "is-profit"}">${M(T.profitAfterAdsPaisa)}</dd><span class="muted">after product cost and ad spend</span></div>
        <div><dt>Not from ads</dt><dd class="fig">${num(T.organicOrders)}</dd><span class="muted">${M(T.organicRevenuePaisa)} sales</span></div>
      </dl>
      ${a.daily.length ? `<div class="ads4__chart" role="img" aria-label="Ad spend and sales from ads by day">${a.daily.map((d) => `<div class="ads4__day" title="${esc(day(d.day))}: spend ${tkPlain(d.spendMinor || 0)}, sales ${tkPlain(d.adRevenuePaisa || 0)}"><i class="bar-loss" style="height:${Math.round(((d.spendMinor || 0) / maxDay) * 100)}%"></i><i class="bar-rev" style="height:${Math.round(((d.adRevenuePaisa || 0) / maxDay) * 100)}%"></i></div>`).join("")}</div><p class="legend muted"><span class="bar-loss"></span>Ad spend <span class="bar-rev"></span>Sales from ads</p>` : ""}
      <div class="table-wrap">${a.campaigns.length || a.organic.orders ? `<table class="table ads4__table"><thead><tr><th scope="col">Campaign</th><th class="num">Spend</th><th class="num">Platform says</th><th class="num">Orders</th><th class="num hide-sm">Delivered</th><th class="num hide-sm">Returned</th><th class="num">Sales</th><th class="num">Real ROAS</th><th class="num hide-sm">Per order</th><th class="num">Profit after ads</th></tr></thead><tbody>
        ${a.campaigns.map((c) => `<tr><td><span class="chip chip--quiet">${esc(PROV[c.provider] || c.provider)}</span> ${esc(c.campaignName || "Unnamed campaign")}${c.matched ? "" : `<br><span class="muted">Orders tagged with an ad that isn't synced</span>`}${c.comparable ? "" : `<br><span class="muted">Spent in ${esc(c.currency)}</span>`}</td>
          <td class="num fig">${c.spendMinor ? (c.comparable ? tk(c.spendMinor) : `${(c.spendMinor / 100).toLocaleString("en-IN")} ${esc(c.currency)}`) : "–"}</td>
          <td class="num fig">${c.platformConversions ? `${num(c.platformConversions)}${c.platformRoas ? `<br><span class="muted">${x(c.platformRoas)}</span>` : ""}` : "–"}</td>
          <td class="num fig">${num(c.orders)}${c.cancelled ? `<br><span class="muted">${c.cancelled} cancelled</span>` : ""}</td><td class="num fig hide-sm">${num(c.delivered)}${c.deliveryRatePct != null ? `<br><span class="muted">${c.deliveryRatePct}%</span>` : ""}</td><td class="num fig hide-sm">${num(c.returned)}</td>
          <td class="num fig">${M(c.revenuePaisa)}</td><td class="num fig ${c.roas != null && c.roas < 1 ? "is-loss" : ""}">${x(c.roas)}</td><td class="num fig hide-sm">${M(c.costPerOrderMinor)}</td>
          <td class="num fig ${c.profitAfterAdsPaisa != null && c.profitAfterAdsPaisa < 0 ? "is-loss" : "is-profit"}">${M(c.profitAfterAdsPaisa)}</td></tr>`).join("")}
        <tr class="ads4__org"><td>Not from an ad</td><td class="num">–</td><td class="num">–</td><td class="num fig">${num(a.organic.orders)}</td><td class="num fig hide-sm">${num(a.organic.delivered)}</td><td class="num fig hide-sm">${num(a.organic.returned)}</td><td class="num fig">${M(a.organic.revenuePaisa)}</td><td class="num">–</td><td class="num hide-sm">–</td><td class="num fig">${M(a.organic.grossProfitPaisa)}</td></tr>
        </tbody></table>` : empty("No ad spend or orders in these dates", "Connect your ad accounts in Couriers and payments → Ad accounts, and orders get matched to campaigns automatically.")}</div>
      <details class="ads4__how"><summary>How orders are matched to ads</summary><ul>
        <li><strong>Website orders</strong>: from the utm_source and utm_campaign in the ad link. Add <code>?utm_source=facebook&amp;utm_campaign={{campaign.name}}</code> to your Meta ad links.</li>
        <li><strong>Chat orders</strong>: from the ad the customer tapped before messaging (Click-to-Messenger and Click-to-WhatsApp ads).</li>
        <li><strong>Phone and walk-in orders</strong>: set the ad by hand on the order.</li>
        <li><strong>Real ROAS</strong> counts the sales of orders not cancelled. <strong>Profit after ads</strong> takes away product cost, courier fees and the spend. The platform's own numbers are shown beside them so you can see how far they differ.</li></ul></details>
    </div>`;
    $("#ads-r").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/reports/ads?from=${$("#ads-f").value}&to=${$("#ads-t").value}`; });
  }

  /* =====================================================================
     CALLS: automatic order confirmation calls
     ===================================================================== */
  const baseCalls = SCREENS.calls;
  const CALL_ST = { RINGING: "Ringing", IN_PROGRESS: "Answered", COMPLETED: "Finished", MISSED: "Missed", NO_ANSWER: "No answer", BUSY: "Busy", FAILED: "Failed" };
  const DIGIT_SAID = (s, d) => (!d ? "" : d === s.confirmKey ? "Pressed " + d + ": confirmed" : d === s.cancelKey ? "Pressed " + d + ": cancelled" : d === s.agentKey ? "Pressed " + d + ": wants to talk" : "Pressed " + d);
  SCREENS.calls = async (r, quiet) => {
    if (r.q.get("f") === "auto") return autoCalls(r);
    if (baseCalls) await baseCalls(r, quiet);
    if (stale("calls")) return;
    const tabs = $(".tabs", main());
    if (tabs && !$("[data-auto-tab]", tabs)) {
      const n = await API.get("/calls?f=auto&limit=1").then((d) => d.counts.auto || 0).catch(() => 0);
      tabs.insertAdjacentHTML("beforeend", `<a class="tab" role="tab" data-auto-tab href="#/calls?f=auto" aria-selected="false">${icon("i-bolt", 12)}Auto confirm calls<span class="fig">${n}</span></a>`);
    }
  };
  async function autoCalls(r) {
    if (!$(".ac4", main())) loading("Loading automatic calls");
    let data, s;
    try { [data, s] = await Promise.all([API.get("/calls?f=auto&limit=100"), API.get("/settings")]); } catch (e) { fail(e); return; }
    if (stale("calls")) return;
    const a = s.autoCall, editable = can("calls", "edit"), canSet = can("settings", "edit");
    const live = data.items.filter((c) => c.provider === "demo" && ["RINGING", "IN_PROGRESS"].includes(c.status));
    main().innerHTML = `<div class="page ac4">
      ${head("Call center", "Automatic calls ask customers to confirm their order: press 1 to confirm, 2 to cancel, 3 to talk to someone. The order updates by itself.")}
      <div class="tabs" role="tablist"><a class="tab" role="tab" href="#/calls" aria-selected="false">All</a><a class="tab" role="tab" href="#/calls?f=missed" aria-selected="false">Missed</a><a class="tab" role="tab" href="#/calls?f=in" aria-selected="false">Incoming</a><a class="tab" role="tab" href="#/calls?f=out" aria-selected="false">Outgoing</a><a class="tab" role="tab" href="#/calls?f=auto" aria-selected="true">${icon("i-bolt", 12)}Auto confirm calls<span class="fig">${num(data.counts.auto || 0)}</span></a></div>
      <div class="alert ${a.enabled ? "alert--ok" : ""}">${icon(a.enabled ? "i-check" : "i-alert", 16)}<div><strong>${a.enabled ? `On: new ${a.statuses.map((k) => ST[k].toLowerCase()).join(" and ")} orders get a call ${a.delayMinutes} minutes after they come in` : "Automatic calls are off"}</strong><p>${a.enabled ? `Between ${a.fromHour}:00 and ${a.toHour}:00, up to ${a.maxAttempts} tries ${a.retryMinutes} minutes apart. Unanswered orders go to the Follow up tab.` : "Turn them on below, or call one order from its page with Confirmation call."}</p></div></div>
      ${live.length ? `<section class="side-block ac4__live"><h2 class="h-sm">Demo calls waiting for an answer</h2><p class="muted">The Demo line doesn't ring a real phone. Press what the customer would press.</p>${live.map((c) => `<div class="ac4__call"><div><strong>${esc(c.contact ? c.contact.name : c.to)}</strong> ${c.order ? `<a class="fig" href="#/orders/${c.order.number}">order ${c.order.number}</a>, ${tk(c.order.totalPaisa)}` : ""}</div>${editable ? `<div class="keypad">${[a.confirmKey, a.cancelKey, a.agentKey].filter(Boolean).map((d) => `<button class="btn btn--quiet btn--sm" type="button" data-press="${c.id}" data-d="${d}"><span class="fig">${d}</span> ${d === a.confirmKey ? "Confirm" : d === a.cancelKey ? "Cancel" : "Talk"}</button>`).join("")}<button class="btn btn--plain btn--sm" type="button" data-press="${c.id}" data-d="0">No answer</button></div>` : ""}</div>`).join("")}</section>` : ""}
      <div class="orders">
        <div class="table-wrap">${data.items.length ? `<table class="table"><thead><tr><th>Customer</th><th>Order</th><th>Call</th><th>Answer</th><th class="hide-sm">When</th></tr></thead><tbody>${data.items.map((c) => `<tr>
          <td>${esc(c.contact ? c.contact.name : c.to)}<br><span class="muted fig">${esc(c.to)}</span></td>
          <td>${c.order ? `<a class="fig" href="#/orders/${c.order.number}">${c.order.number}</a> ${stChip(c.order.status)}` : "–"}</td>
          <td><span class="chip ${["MISSED", "NO_ANSWER", "BUSY", "FAILED"].includes(c.status) ? "chip--warn" : ""}">${CALL_ST[c.status] || c.status}</span>${c.attempt > 1 ? ` <span class="muted">try ${c.attempt}</span>` : ""}${c.provider === "demo" ? ` <span class="chip chip--quiet">Demo</span>` : ""}</td>
          <td>${esc(DIGIT_SAID(a, c.digits)) || `<span class="muted">${c.status === "COMPLETED" ? "Pressed nothing" : "–"}</span>`}</td><td class="hide-sm muted">${esc(stamp(c.startedAt))}</td></tr>`).join("")}</tbody></table>`
          : empty("No automatic calls yet", "Turn them on, or press Confirmation call on an order to try one.")}</div>
        <aside class="desk-panel"><form class="dk-form" id="ac-f"><h2 class="h-sm">Settings</h2>
          <label class="check check--block"><input type="checkbox" data-k="enabled" ${a.enabled ? "checked" : ""} ${canSet ? "" : "disabled"}><span><strong>Call new orders automatically</strong><span class="field__help">Needs a phone line (Twilio, or the Demo line to try) in Couriers and payments → Calling</span></span></label>
          <div class="checks"><span class="muted">Orders that are</span>${["UNPROCESSED", "PENDING"].map((k) => `<label class="check"><input type="checkbox" data-st="${k}" ${a.statuses.includes(k) ? "checked" : ""} ${canSet ? "" : "disabled"}>${ST[k]}</label>`).join("")}</div>
          <div class="checks"><span class="muted">From</span>${[["ONLINE", "Chats and phone"], ["STOREFRONT", "Website"]].map(([k, l]) => `<label class="check"><input type="checkbox" data-src="${k}" ${a.sources.includes(k) ? "checked" : ""} ${canSet ? "" : "disabled"}>${l}</label>`).join("")}</div>
          <div class="two"><div class="field"><label for="ac-d">Wait (minutes)</label><input id="ac-d" class="input fig" type="number" min="0" max="1440" data-k="delayMinutes" value="${a.delayMinutes}"></div><div class="field"><label for="ac-m">Only orders over ৳</label><input id="ac-m" class="input fig" inputmode="decimal" data-k="minTotalTaka" value="${a.minTotalPaisa / 100}"></div></div>
          <div class="two"><div class="field"><label for="ac-a">Tries</label><input id="ac-a" class="input fig" type="number" min="1" max="5" data-k="maxAttempts" value="${a.maxAttempts}"></div><div class="field"><label for="ac-r">Minutes between tries</label><input id="ac-r" class="input fig" type="number" min="5" max="1440" data-k="retryMinutes" value="${a.retryMinutes}"></div></div>
          <div class="two"><div class="field"><label for="ac-fh">Call from</label><input id="ac-fh" class="input fig" type="number" min="0" max="23" data-k="fromHour" value="${a.fromHour}"></div><div class="field"><label for="ac-th">until</label><input id="ac-th" class="input fig" type="number" min="1" max="24" data-k="toHour" value="${a.toHour}"></div></div>
          <div class="field"><label for="ac-l">Voice</label><select id="ac-l" class="select" data-k="language">${[["bn-IN", "Bangla"], ["en-IN", "English (India)"], ["en-US", "English (US)"], ["hi-IN", "Hindi"]].map(([k, l]) => `<option value="${k}" ${a.language === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="field"><label for="ac-s">What the call says</label><textarea id="ac-s" class="textarea" rows="5" data-k="script">${esc(a.script)}</textarea><span class="field__help">{name}, {shop}, {order}, {total} and {items} are filled in</span></div>
          <div class="two"><div class="field"><label for="ac-ck">Confirm key</label><input id="ac-ck" class="input fig" maxlength="1" data-k="confirmKey" value="${esc(a.confirmKey)}"></div><div class="field"><label for="ac-xk">Cancel key</label><input id="ac-xk" class="input fig" maxlength="1" data-k="cancelKey" value="${esc(a.cancelKey)}"></div></div>
          <div class="two"><div class="field"><label for="ac-ak">Talk-to-someone key</label><input id="ac-ak" class="input fig" maxlength="1" data-k="agentKey" value="${esc(a.agentKey)}"></div><div class="field"><label for="ac-an">Put them through to</label><input id="ac-an" class="input fig" data-k="agentNumber" value="${esc(a.agentNumber)}" placeholder="01XXXXXXXXX"></div></div>
          ${canSet ? `<div class="page__actions"><button class="btn btn--sm" type="submit">Save</button></div>` : ""}</form></aside>
      </div></div>`;
    $$("[data-press]").forEach((b) => b.addEventListener("click", () => busy(b, async () => { try { await API.post(`/calls/${b.dataset.press}/press`, { digit: b.dataset.d }); toast(b.dataset.d === a.confirmKey ? "Customer confirmed. The order is confirmed." : b.dataset.d === a.cancelKey ? "Customer cancelled. The order is cancelled." : b.dataset.d === "0" ? "Marked as not answered." : "The customer wants to talk: the order is on today's follow-up list."); rerender(); } catch (err) { fail(err); } })));
    $("#ac-f").addEventListener("submit", async (e) => {
      e.preventDefault(); const f = e.currentTarget, out = {};
      $$("[data-k]", f).forEach((el) => { out[el.dataset.k] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value; });
      out.minTotalPaisa = Math.round((Number(out.minTotalTaka) || 0) * 100); delete out.minTotalTaka;
      out.statuses = $$("[data-st]:checked", f).map((c) => c.dataset.st); out.sources = $$("[data-src]:checked", f).map((c) => c.dataset.src);
      try { await API.patch("/settings/autoCall", out); toast("Saved."); rerender(); } catch (err) { fail(err); }
    });
  }

  /* =====================================================================
     DESIGN IMPORT for the website builder (modules.js opens it with the builder's apply hook)
     ===================================================================== */
  /** The main colours of a picture, most common first, skipping near-duplicates. */
  function paletteOf(img) {
    const c = document.createElement("canvas"), n = 72; c.width = n; c.height = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * n) || n);
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data, count = new Map();
    for (let i = 0; i < px.length; i += 4) { if (px[i + 3] < 200) continue; const k = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3); count.set(k, (count.get(k) || 0) + 1); }
    const hex = (k) => "#" + [(k >> 10) & 31, (k >> 5) & 31, k & 31].map((v) => ((v << 3) | 4).toString(16).padStart(2, "0")).join("");
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const out = [];
    for (const [k] of [...count.entries()].sort((a, b) => b[1] - a[1])) { const h = hex(k), v = rgb(h); if (out.every((o) => { const w = rgb(o); return Math.abs(w[0] - v[0]) + Math.abs(w[1] - v[1]) + Math.abs(w[2] - v[2]) > 60; })) out.push(h); if (out.length >= 8) break; }
    return out;
  }
  /** A picture shrunk to at most 1568 px on its longest side, as JPEG base64 (what the AI reads best). */
  function shrink(img) {
    const max = 1568, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That picture couldn't be opened")); i.src = src; });
  const blockName = (t) => t.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  DK.designImport = ({ site, page, apply }) => {
    const st = { file: null, preview: null, result: null };
    const d = modal("Import a design", `<form class="dk-form di" id="di-f">
      <p>Found a website or a Dribbble shot you like? Paste the link or upload a screenshot. We take its colours, corners and section order, and build this page from your own blocks and products. Text is written fresh for your shop, nothing is copied.</p>
      <div class="field"><label for="di-u">Link</label><input id="di-u" class="input" type="url" placeholder="https://dribbble.com/shots/… or any website or picture link"></div>
      <label class="drop" id="di-drop"><input type="file" id="di-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>${icon("i-up", 20)}<span id="di-name">Or choose a screenshot (PNG, JPG, WebP)</span></label>
      <div class="two"><div class="field"><label for="di-k">Make it a</label><select id="di-k" class="select"><option value="store" ${page && page.path === "/" ? "selected" : ""}>Shop home page</option><option value="landing" ${page && page.path !== "/" ? "selected" : ""}>One-product landing page</option></select></div>
      <div class="field"><label for="di-n">Notes</label><input id="di-n" class="input" maxlength="800" placeholder="Dark look, write in Bangla, focus on Eid offer"></div></div>
      <div class="page__actions"><button class="btn btn--sm" type="submit">Make the design</button></div>
      <div id="di-out" aria-live="polite"></div></form>`, { wide: true });
    const drop = $("#di-drop", d.el);
    const take = (file) => { if (!file) return; if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast("Use a PNG, JPG, WebP or GIF picture."); return; } if (file.size > 15 * 1024 * 1024) { toast("That picture is over 15 MB."); return; } st.file = file; $("#di-name", d.el).textContent = file.name; $("#di-u", d.el).value = ""; };
    $("#di-file", d.el).addEventListener("change", (e) => take(e.target.files[0]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); take(e.dataTransfer.files[0]); });
    d.el.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) take(f); });
    $("#di-f", d.el).addEventListener("submit", (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const url = $("#di-u", d.el).value.trim(), kind = $("#di-k", d.el).value, notes = $("#di-n", d.el).value.trim() || undefined;
      if (!url && !st.file) { toast("Paste a link or choose a picture."); return; }
      const out = $("#di-out", d.el);
      out.innerHTML = `<p class="muted">${icon("i-spark", 14)} Looking at the design…</p>`;
      try {
        let res;
        if (st.file) {
          const src = URL.createObjectURL(st.file), img = await loadImg(src);
          st.preview = src;
          const palette = paletteOf(img), data = shrink(img);
          res = await API.post(`/sites/${site.id}/design-import`, { imageBase64: data, mediaType: "image/jpeg", palette, kind, notes });
        } else {
          res = await API.post(`/sites/${site.id}/design-import`, { url, kind, notes });
          // Without the AI, colours come from the picture: read them here and ask again with the palette.
          if (res.source && res.source.imageUrl) {
            const pr = await API.raw("GET", `/sites/design-image?url=${encodeURIComponent(res.source.imageUrl)}`).catch(() => null);
            if (pr && pr.ok) { st.preview = URL.createObjectURL(await pr.blob()); if (res.provider === "basic") { const palette = paletteOf(await loadImg(st.preview)); res = { ...(await API.post(`/sites/${site.id}/design-import`, { palette, kind, notes })), source: res.source }; } }
          }
        }
        st.result = res;
        const t = res.theme;
        out.innerHTML = `<div class="di__res">${st.preview ? `<img class="di__shot" src="${esc(st.preview)}" alt="The design you imported">` : ""}
          <div><p><span class="chip ${res.provider === "claude" ? "chip--ink" : "chip--quiet"}">${res.provider === "claude" ? "Made by the AI" : "Colours only"}</span>${res.source && res.source.title ? ` <span class="muted">${esc(res.source.title)}</span>` : ""}</p><p>${esc(res.summary)}</p>
          <div class="di__sw">${["primary", "background", "text"].map((k) => `<span><i style="background:${esc(t[k])}"></i>${{ primary: "Brand", background: "Background", text: "Text" }[k]} <span class="fig muted">${esc(t[k])}</span></span>`).join("")}<span>Corners <span class="fig">${t.radius}px</span>, ${esc(t.font)} font</span></div>
          <ol class="di__blocks">${res.blocks.map((b) => `<li>${esc(blockName(b.type))}${b.props && b.props.heading ? `: <span class="muted">${esc(String(b.props.heading).slice(0, 50))}</span>` : ""}</li>`).join("")}</ol></div></div>
          <div class="page__actions"><button class="btn btn--sm" type="button" data-di="replace">Use it for this page</button><button class="btn btn--quiet btn--sm" type="button" data-di="append">Add the blocks below</button><button class="btn btn--plain btn--sm" type="button" data-di="theme">Colours only</button></div>
          <p class="muted">You can undo with Ctrl+Z, and nothing is live until you publish.</p>`;
        $$("[data-di]", out).forEach((b) => b.addEventListener("click", () => {
          const mode = b.dataset.di;
          if (mode === "replace" && !confirm(`Replace the blocks on ${page ? page.title : "this page"} with the imported design?`)) return;
          apply({ theme: res.theme, blocks: mode === "theme" ? null : res.blocks, mode });
          d.close(); toast(mode === "theme" ? "Colours applied." : "Design applied. Change any block's words and pictures on the left.");
        }));
      } catch (err) { out.innerHTML = ""; fail(err); }
    }); });
  };
})();
