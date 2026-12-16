/* Dakghor: order and chat linking, chat tags, comment filtering, channels, team and payroll, monthly books.
   Dialogs used by the inbox and orders (app.js) live on window.DK; screens register on window.SCREENS. */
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
  const tk = (paisa) => { const v = Math.round(paisa) / 100; return `<span class="tk">৳</span>${v.toLocaleString("en-IN", Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
  const tkPlain = (paisa) => `৳${(Math.round(paisa) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const num = (n) => Number(n || 0).toLocaleString("en-IN");
  const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : day(d); };
  const loading = (label = "Loading") => { main().innerHTML = `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 5 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">${label}</span></div>`; };
  const stale = (mod) => U().parse().mod !== mod;
  const head = (title, sub, actions = "") => `<div class="page__head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${actions ? `<div class="page__actions">${actions}</div>` : ""}</div>`;
  const chBadge = (type, name) => { const p = (D().platforms || []).find((x) => x.type === type) || { label: type, icon: "ch-web" }; return `<span class="ch">${icon(p.icon, 14)}${esc(name || p.label)}</span>`; };
  const STATUS = { PENDING: "Pending", CONFIRMED: "Confirmed", PICKUP_BOOKED: "Pickup booked", IN_TRANSIT: "In transit", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  const VIA = { chat: ["Chat", "i-inbox"], comment: ["Comment", "i-comment"], phone: ["Phone call", "i-phone"], website: ["Website", "i-globe"], pos: ["Shop counter", "i-register"], manual: ["Added by hand", "i-plus"] };
  const REASONS = { placed: "Order placed in this chat", cancel: "Wants to cancel", change: "Wants to change or exchange", delivery: "Asking about delivery", payment: "About payment", complaint: "Complaint", other: "Other" };
  const reasonOptions = (sel) => Object.entries(REASONS).map(([k, l]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${l}</option>`).join("");
  const SCREENS = window.SCREENS = window.SCREENS || {};
  const DK = window.DK = {};
  DK.VIA = VIA;
  DK.viaChip = (via, links) => { const [l, ic] = VIA[via] || VIA.manual; return `<span class="via via--${esc(via)}">${icon(ic, 12)}${l}</span>${links && links.length ? `<span class="via-link" title="${links.length} chat${links.length > 1 ? "s" : ""} attached">${icon("i-link", 12)}${links.length}</span>` : ""}`; };
  DK.tagChip = (name) => { const t = (D().tagDefs || []).find((x) => x.name === name); return `<span class="tag tag--${esc(t ? t.color : "gray")}">${esc(name)}</span>`; };

  /* ---------- modal ---------- */
  function modal(title, body, { wide = false, onClose } = {}) {
    const dlg = document.createElement("dialog");
    dlg.className = `dk-modal${wide ? " dk-modal--wide" : ""}`;
    dlg.innerHTML = `<div class="dk-modal__head"><h2>${title}</h2><button class="icon-btn" type="button" data-x aria-label="Close">${icon("i-x", 18)}</button></div><div class="dk-modal__body">${body}</div>`;
    document.body.appendChild(dlg);
    const close = () => { if (dlg.open) dlg.close(); };
    dlg.addEventListener("close", () => { dlg.remove(); onClose && onClose(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
    $("[data-x]", dlg).addEventListener("click", close);
    dlg.showModal();
    return { el: dlg, close };
  }
  DK.modal = modal;
  const busy = async (btn, fn) => { btn.disabled = true; btn.setAttribute("aria-busy", "true"); try { return await fn(); } finally { btn.disabled = false; btn.removeAttribute("aria-busy"); } };

  /* =====================================================================
     NEW ORDER (from a chat, or a phone / walk-in order from the Orders page)
     ===================================================================== */
  DK.orderDialog = ({ conv = null, onDone } = {}) => {
    const k = conv ? conv.contact : {};
    const products = D().products.filter((p) => p.stock > 0);
    const lines = [{ id: products[0] ? products[0]._id : "", qty: 1 }];
    const opt = (sel) => products.map((p) => `<option value="${p._id}" ${p._id === sel ? "selected" : ""}>${esc(p.name)} · ৳${num(p.price)} · ${p.stock} left</option>`).join("");
    const { el, close } = modal(conv ? `New order for ${esc(conv.name)}` : "New order", `
      <form class="dk-form" id="no-form">
        ${conv ? `<p class="muted dk-note">${icon("i-link", 14)}The order is attached to this ${esc((D().channels[conv.channel] || {}).label || "")} chat, so you can follow it from both places.</p>` : `<div class="field"><label for="no-origin">How did it come in?</label><select id="no-origin" class="select"><option value="phone">Phone call</option><option value="manual">Walk-in or other</option><option value="comment">Comment on a post</option><option value="chat">Chat (attach the chat later)</option></select></div>`}
        <div class="two"><div class="field"><label for="no-name">Customer name</label><input id="no-name" class="input" required value="${esc(conv ? conv.name : "")}"></div>
        <div class="field"><label for="no-phone">Phone</label><input id="no-phone" class="input fig" inputmode="tel" value="${esc(k.phone && /\d/.test(k.phone) ? k.phone : "")}" placeholder="01XXXXXXXXX"></div></div>
        <div class="field"><label for="no-addr">Delivery address</label><textarea id="no-addr" class="textarea" rows="2" required placeholder="House, road, area, district">${esc(k.address || "")}</textarea></div>
        <fieldset class="dk-lines"><legend>Items</legend><div id="no-lines"></div><button class="btn btn--plain btn--sm" type="button" data-add-line>${icon("i-plus", 14)}Add item</button></fieldset>
        <div class="three"><div class="field"><label for="no-del">Delivery ৳</label><input id="no-del" class="input fig" inputmode="decimal" placeholder="By address"></div>
        <div class="field"><label for="no-disc">Discount ৳</label><input id="no-disc" class="input fig" inputmode="decimal" placeholder="0"></div>
        <div class="field"><label for="no-pay">Payment</label><select id="no-pay" class="select"><option value="COD">Cash on delivery</option><option value="BKASH">bKash</option><option value="NAGAD">Nagad</option><option value="CARD">Card</option><option value="ONLINE">Online</option></select></div></div>
        <div class="field"><label for="no-note">Note for the team</label><input id="no-note" class="input" placeholder="Optional, e.g. call before delivery"></div>
        <div class="dk-total"><span>Items</span><strong id="no-sum"></strong></div>
        <div class="page__actions"><button class="btn" type="submit">${icon("i-check", 16)}Place order</button><button class="btn btn--plain" type="button" data-x2>Cancel</button></div>
      </form>`);
    const draw = () => {
      $("#no-lines", el).innerHTML = lines.map((l, i) => `<div class="dk-line"><select class="select" data-l="${i}" aria-label="Product">${opt(l.id)}</select><input class="input fig" type="number" min="1" value="${l.qty}" data-q="${i}" aria-label="Quantity">${lines.length > 1 ? `<button class="icon-btn" type="button" data-rm="${i}" aria-label="Remove">${icon("i-trash", 16)}</button>` : ""}</div>`).join("");
      $$("[data-l]", el).forEach((s) => s.addEventListener("change", () => { lines[+s.dataset.l].id = s.value; sum(); }));
      $$("[data-q]", el).forEach((s) => s.addEventListener("input", () => { lines[+s.dataset.q].qty = Math.max(1, +s.value || 1); sum(); }));
      $$("[data-rm]", el).forEach((b) => b.addEventListener("click", () => { lines.splice(+b.dataset.rm, 1); draw(); }));
      sum();
    };
    const sum = () => {
      const items = lines.reduce((n, l) => n + (products.find((p) => p._id === l.id)?.price || 0) * l.qty, 0);
      const del = Number($("#no-del", el).value) || 0, disc = Number($("#no-disc", el).value) || 0;
      $("#no-sum", el).innerHTML = `৳${num(items)}${del ? ` + ৳${num(del)} delivery` : " + delivery"}${disc ? ` − ৳${num(disc)}` : ""}`;
    };
    if (!products.length) { $("#no-lines", el).innerHTML = `<p class="muted">Nothing is in stock. Add stock in Inventory first.</p>`; } else draw();
    ["#no-del", "#no-disc"].forEach((s) => $(s, el).addEventListener("input", sum));
    $("[data-add-line]", el).addEventListener("click", () => { lines.push({ id: products[0]._id, qty: 1 }); draw(); });
    $("[data-x2]", el).addEventListener("click", close);
    $("#no-form", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.submitter || $("button[type=submit]", el);
      const delv = $("#no-del", el).value.trim(), disc = $("#no-disc", el).value.trim();
      const body = {
        ...(conv ? { conversationId: conv.id } : { origin: $("#no-origin", el).value }),
        items: lines.filter((l) => l.id).map((l) => ({ productId: l.id, quantity: l.qty })),
        customerName: $("#no-name", el).value.trim(), phone: $("#no-phone", el).value.trim() || undefined, address: $("#no-addr", el).value.trim(),
        paymentMode: $("#no-pay", el).value, note: $("#no-note", el).value.trim() || undefined,
        ...(delv ? { deliveryChargeTaka: Number(delv) } : {}), ...(disc ? { discountTaka: Number(disc) } : {}),
      };
      if (!body.items.length) return toast("Add at least one item.");
      await busy(btn, async () => {
        try {
          const o = await API.post("/orders", body);
          close();
          toast(conv ? `Order ${o.number} placed and attached to this chat.` : `Order ${o.number} placed.`);
          await API.refresh();
          onDone && onDone(o);
        } catch (err) { fail(err); }
      });
    });
  };

  /* =====================================================================
     ATTACH: an order to a chat, or a chat to an order
     ===================================================================== */
  const orderRow = (o, btn) => `<li class="pick"><div><strong class="fig">#${o.number}</strong> ${esc(o.customerName)} <span class="muted">· ${esc(o.items || "")}</span><br><span class="muted">${STATUS[o.status] || o.status} · ${tkPlain(o.totalPaisa)} · ${day(o.createdAt)}${o.why ? ` · ${esc(o.why)}` : ""}</span> ${DK.viaChip(o.via)}</div>${btn}</li>`;
  DK.attachOrderDialog = async (conv, onDone) => {
    const { el, close } = modal(`Attach an order to ${esc(conv.name)}'s chat`, `
      <p class="muted dk-note">Use this when the customer writes about an order they already placed, for example on the website, to cancel or change it. The order and this chat then show each other.</p>
      <div class="two"><div class="field"><label for="ao-reason">Why is the customer writing?</label><select id="ao-reason" class="select">${reasonOptions("cancel")}</select></div>
      <div class="field"><label for="ao-note">Note</label><input id="ao-note" class="input" placeholder="Optional"></div></div>
      <h3 class="h-xs">Probably this customer's</h3><ul class="picks" id="ao-sug"><li class="muted">Looking…</li></ul>
      <h3 class="h-xs">Find another order</h3><div class="field"><label class="visually-hidden" for="ao-q">Order number, phone or name</label><input id="ao-q" class="input" placeholder="Order number, phone or name"></div><ul class="picks" id="ao-res"></ul>`, { wide: true });
    const attach = async (b) => busy(b, async () => {
      try {
        const r = await API.post(`/conversations/${conv.id}/orders`, { orderId: b.dataset.attach, reason: $("#ao-reason", el).value, note: $("#ao-note", el).value.trim() || undefined });
        close(); toast(`Order ${r.order.number} attached to this chat.`); await API.refresh(); onDone && onDone(r);
      } catch (err) { fail(err); }
    });
    const bind = (root) => $$("[data-attach]", root).forEach((b) => b.addEventListener("click", () => attach(b)));
    try {
      const r = await API.get(`/conversations/${conv.id}/orders`);
      $("#ao-sug", el).innerHTML = r.suggested.length ? r.suggested.map((o) => orderRow(o, `<button class="btn btn--quiet btn--sm" type="button" data-attach="${o.id}">Attach</button>`)).join("") : `<li class="muted">No other orders from this customer or phone number. Search below.</li>`;
      bind($("#ao-sug", el));
    } catch (err) { $("#ao-sug", el).innerHTML = `<li class="muted">${esc(err.message)}</li>`; }
    $("#ao-q", el).addEventListener("input", U().debounce(async (e) => {
      const q = e.target.value.trim(); if (q.length < 2) { $("#ao-res", el).innerHTML = ""; return; }
      try {
        const r = await API.get(`/orders?q=${encodeURIComponent(q)}&limit=8`);
        $("#ao-res", el).innerHTML = r.items.length ? r.items.map((o) => orderRow({ ...o, items: o.items.map((i) => i.name).join(", ") }, `<button class="btn btn--quiet btn--sm" type="button" data-attach="${o.id}">Attach</button>`)).join("") : `<li class="muted">No order matches “${esc(q)}”.</li>`;
        bind($("#ao-res", el));
      } catch (err) { fail(err); }
    }, 250));
    $("#ao-q", el).focus();
  };

  const chatRow = (c, btn) => `<li class="pick"><div><strong>${esc(c.name)}</strong> ${chBadge(c.channel, c.page)}<br><span class="muted">${esc((c.lastMessagePreview || "").slice(0, 70))} · ${ago(c.lastMessageAt)}${c.why ? ` · ${esc(c.why)}` : ""}</span></div>${btn}</li>`;
  DK.attachChatDialog = async (order, onDone) => {
    const { el, close } = modal(`Attach a chat to order ${esc(order.id)}`, `
      <p class="muted dk-note">The customer wrote about this order in a chat (to cancel, change or ask about delivery). Attach it so the whole story stays with the order.</p>
      <div class="two"><div class="field"><label for="ac-reason">What is the chat about?</label><select id="ac-reason" class="select">${reasonOptions(order.via === "chat" && !order.links.length ? "placed" : "other")}</select></div>
      <div class="field"><label for="ac-note">Note</label><input id="ac-note" class="input" placeholder="Optional"></div></div>
      <h3 class="h-xs">Chats with this customer</h3><ul class="picks" id="ac-sug"><li class="muted">Looking…</li></ul>
      <h3 class="h-xs">Find another chat</h3><div class="field"><label class="visually-hidden" for="ac-q">Name, phone or message</label><input id="ac-q" class="input" placeholder="Name, phone or words from the chat"></div><ul class="picks" id="ac-res"></ul>`, { wide: true });
    const attach = async (b) => busy(b, async () => {
      try {
        await API.post(`/orders/${order._id}/chats`, { conversationId: b.dataset.attach, reason: $("#ac-reason", el).value, note: $("#ac-note", el).value.trim() || undefined });
        close(); toast(`Chat attached to order ${order.id}.`); await API.refresh(); onDone && onDone();
      } catch (err) { fail(err); }
    });
    const bind = (root) => $$("[data-attach]", root).forEach((b) => b.addEventListener("click", () => attach(b)));
    try {
      const r = await API.get(`/orders/${order._id}/chats`);
      $("#ac-sug", el).innerHTML = r.suggested.length ? r.suggested.map((c) => chatRow(c, `<button class="btn btn--quiet btn--sm" type="button" data-attach="${c.id}">Attach</button>`)).join("") : `<li class="muted">No other chat with this customer or phone number. Search below.</li>`;
      bind($("#ac-sug", el));
    } catch (err) { $("#ac-sug", el).innerHTML = `<li class="muted">${esc(err.message)}</li>`; }
    $("#ac-q", el).addEventListener("input", U().debounce(async (e) => {
      const q = e.target.value.trim(); if (q.length < 2) { $("#ac-res", el).innerHTML = ""; return; }
      try {
        const r = await API.get(`/conversations?q=${encodeURIComponent(q)}&limit=8`);
        $("#ac-res", el).innerHTML = r.items.length ? r.items.map((c) => chatRow(c, `<button class="btn btn--quiet btn--sm" type="button" data-attach="${c.id}">Attach</button>`)).join("") : `<li class="muted">No chat matches “${esc(q)}”.</li>`;
        bind($("#ac-res", el));
      } catch (err) { fail(err); }
    }, 250));
    $("#ac-q", el).focus();
  };

  /* Orders section in the chat's details panel. */
  DK.chatOrdersSection = async (conv, el) => {
    if (!el) return;
    el.innerHTML = `<div class="section-head"><h2>Orders</h2><div class="dk-row"><button class="btn btn--plain btn--sm" type="button" data-co-attach>${icon("i-link", 14)}Attach</button><button class="btn btn--quiet btn--sm" type="button" data-co-new>${icon("i-plus", 14)}New</button></div></div><div class="skeleton"><i></i><i></i></div>`;
    let r;
    try { r = await API.get(`/conversations/${conv.id}/orders`); } catch (err) { el.querySelector(".skeleton").outerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
    const linked = r.linked.map((o) => `<li class="co">
        <div class="co__top"><a class="fig" href="#/orders/${o.number}">#${o.number}</a><span class="chip ${["RETURNED", "CANCELLED"].includes(o.status) ? "chip--warn" : ""}">${STATUS[o.status] || o.status}</span><span class="fig co__total">${tk(o.totalPaisa)}</span></div>
        <p class="co__items">${esc(o.items)}</p>
        <p class="co__why">${o.reason === "placed" ? icon("i-check", 12) : icon("i-link", 12)}${esc(o.reasonLabel)}${o.via !== "chat" ? ` · came from ${DK.VIA[o.via] ? DK.VIA[o.via][0].toLowerCase() : o.via}` : ""}${o.note ? ` · ${esc(o.note)}` : ""}</p>
        <div class="co__act">
          <label class="visually-hidden" for="co-st-${o.id}">Status of order ${o.number}</label><select class="select select--sm" id="co-st-${o.id}" data-co-status="${o.id}">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === o.status ? "selected" : ""}>${l}</option>`).join("")}</select>
          ${o.reason === "cancel" && !["CANCELLED", "RETURNED", "DELIVERED"].includes(o.status) ? `<button class="btn btn--quiet btn--sm danger" type="button" data-co-cancel="${o.id}">Cancel order</button>` : ""}
          <button class="btn btn--plain btn--sm" type="button" data-co-detach="${o.id}" title="Detach from this chat">Detach</button>
        </div></li>`).join("");
    const sug = r.suggested.slice(0, 3).map((o) => `<li class="co co--sug"><div class="co__top"><span class="fig">#${o.number}</span><span class="muted">${STATUS[o.status] || o.status} · ${day(o.createdAt)}</span><span class="fig co__total">${tk(o.totalPaisa)}</span></div><p class="co__items">${esc(o.items)} · ${DK.viaChip(o.via)}</p><div class="co__act"><select class="select select--sm" data-sug-reason="${o.id}" aria-label="Why">${reasonOptions("other")}</select><button class="btn btn--quiet btn--sm" type="button" data-sug-attach="${o.id}">Attach</button></div></li>`).join("");
    el.innerHTML = `<div class="section-head"><h2>Orders <span class="fig muted">${r.linked.length || ""}</span></h2><div class="dk-row"><button class="btn btn--plain btn--sm" type="button" data-co-attach>${icon("i-link", 14)}Attach</button><button class="btn btn--quiet btn--sm" type="button" data-co-new>${icon("i-plus", 14)}New</button></div></div>
      ${linked ? `<ul class="co-list">${linked}</ul>` : `<p class="muted co-empty">No order attached yet. Place one with New, or attach an order the customer made on the website.</p>`}
      ${sug ? `<h3 class="h-xs">Not attached, same customer</h3><ul class="co-list">${sug}</ul>` : ""}`;
    const again = () => DK.chatOrdersSection(conv, el);
    $("[data-co-new]", el).addEventListener("click", () => DK.orderDialog({ conv }));
    $("[data-co-attach]", el).addEventListener("click", () => DK.attachOrderDialog(conv));
    $$("[data-co-status]", el).forEach((s) => s.addEventListener("change", async () => { try { await API.patch(`/orders/${s.dataset.coStatus}/status`, { status: s.value, note: `Changed from ${conv.name}'s chat` }); toast(`Order is now ${STATUS[s.value]}.`); API.refresh(); } catch (err) { fail(err); again(); } }));
    $$("[data-co-cancel]", el).forEach((b) => b.addEventListener("click", async () => { if (!confirm("Cancel this order? Stock goes back to inventory.")) return; try { await API.patch(`/orders/${b.dataset.coCancel}/status`, { status: "CANCELLED", note: "Customer asked to cancel in chat" }); toast("Order cancelled."); API.refresh(); } catch (err) { fail(err); } }));
    $$("[data-co-detach]", el).forEach((b) => b.addEventListener("click", async () => { if (!confirm("Detach this order from the chat?")) return; try { await API.del(`/conversations/${conv.id}/orders/${b.dataset.coDetach}`); toast("Detached."); API.refresh(); } catch (err) { fail(err); } }));
    $$("[data-sug-attach]", el).forEach((b) => b.addEventListener("click", () => busy(b, async () => { try { const reason = $(`[data-sug-reason="${b.dataset.sugAttach}"]`, el).value; await API.post(`/conversations/${conv.id}/orders`, { orderId: b.dataset.sugAttach, reason }); toast("Order attached."); API.refresh(); } catch (err) { fail(err); } })));
  };

  /* Chats section in the order's side panel. */
  DK.orderChatsSection = async (order, el) => {
    if (!el) return;
    el.innerHTML = `<div class="skeleton"><i></i><i></i></div>`;
    let r;
    try { r = await API.get(`/orders/${order._id}/chats`); } catch (err) { el.innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
    el.innerHTML = `<div class="section-head"><h3 class="h-sm">Chats about this order</h3><button class="btn btn--plain btn--sm" type="button" data-oc-attach>${icon("i-link", 14)}Attach a chat</button></div>
      ${r.linked.length ? `<ul class="co-list">${r.linked.map((c) => `<li class="co"><div class="co__top"><a href="#/messages/${c.id}"><strong>${esc(c.name)}</strong></a>${chBadge(c.channel, c.page)}${c.main ? `<span class="chip chip--quiet" title="Payment links and updates go here">Main chat</span>` : ""}</div><p class="co__why">${c.reason === "placed" ? icon("i-check", 12) : icon("i-link", 12)}${esc(c.reasonLabel)} · ${day(c.linkedAt)}${c.note ? ` · ${esc(c.note)}` : ""}</p><p class="co__items muted">${esc((c.lastMessagePreview || "").slice(0, 80))}</p><div class="co__act"><a class="btn btn--quiet btn--sm" href="#/messages/${c.id}">Open chat</a><button class="btn btn--plain btn--sm" type="button" data-oc-detach="${c.id}">Detach</button></div></li>`).join("")}</ul>`
        : `<p class="muted co-empty">${order.via === "chat" ? "This order was marked as a chat order, but no chat is attached." : "No chat attached. If the customer messages about this order, attach the chat here or from the inbox."}</p>`}
      ${r.suggested.length ? `<h3 class="h-xs">Same customer, not attached</h3><ul class="co-list">${r.suggested.slice(0, 3).map((c) => `<li class="co co--sug"><div class="co__top"><strong>${esc(c.name)}</strong>${chBadge(c.channel, c.page)}<span class="muted">${ago(c.lastMessageAt)}</span></div><div class="co__act"><select class="select select--sm" data-ocs-reason="${c.id}" aria-label="What is it about">${reasonOptions("other")}</select><button class="btn btn--quiet btn--sm" type="button" data-ocs-attach="${c.id}">Attach</button></div></li>`).join("")}</ul>` : ""}`;
    $("[data-oc-attach]", el).addEventListener("click", () => DK.attachChatDialog(order));
    $$("[data-oc-detach]", el).forEach((b) => b.addEventListener("click", async () => { if (!confirm("Detach this chat from the order?")) return; try { await API.del(`/orders/${order._id}/chats/${b.dataset.ocDetach}`); toast("Detached."); API.refresh(); } catch (err) { fail(err); } }));
    $$("[data-ocs-attach]", el).forEach((b) => b.addEventListener("click", () => busy(b, async () => { try { await API.post(`/orders/${order._id}/chats`, { conversationId: b.dataset.ocsAttach, reason: $(`[data-ocs-reason="${b.dataset.ocsAttach}"]`, el).value }); toast("Chat attached."); API.refresh(); } catch (err) { fail(err); } })));
  };

  /* =====================================================================
     TAGS AND LABEL ON A CHAT
     ===================================================================== */
  const LABELS = [["CUSTOMER", "Customer"], ["LEAD", "Lead"], ["ORDER", "Order placed"]];
  DK.labelControl = (conv) => `<div class="seg label-seg" role="group" aria-label="Customer stage">${LABELS.map(([k, l]) => `<button type="button" data-label="${k}" aria-pressed="${conv.label === k}">${l}</button>`).join("")}</div>`;
  DK.bindLabel = (conv, root) => $$("[data-label]", root).forEach((b) => b.addEventListener("click", async () => {
    const k = b.dataset.label; if (k === conv.label) return;
    try {
      if (k === "LEAD") await API.lead(conv.id);
      await API.patch(`/conversations/${conv.id}`, { label: k });
      conv.label = k; $$("[data-label]", root).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.label === k)));
      toast(k === "LEAD" ? `${conv.name} is a lead now, and is in Leads.` : k === "ORDER" ? `${conv.name} marked as order placed.` : `${conv.name} marked as a customer.`);
      API.refresh();
    } catch (err) { fail(err); }
  }));
  DK.tagPicker = (conv) => {
    const sel = new Set(conv.tags || []);
    const { el, close } = modal(`Tags for ${esc(conv.name)}`, `
      <p class="muted dk-note">Tags help you find chats later: filter the inbox by any tag.</p>
      <div class="field"><span class="field__label">Stage</span>${DK.labelControl(conv)}</div>
      <div class="tag-pick" id="tp-list"></div>
      <form class="row-input" id="tp-new"><label class="visually-hidden" for="tp-name">New tag</label><input id="tp-name" class="input" maxlength="40" placeholder="New tag, e.g. Eid order"><select id="tp-color" class="select" aria-label="Colour">${["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"].map((c) => `<option>${c}</option>`).join("")}</select><button class="btn btn--quiet btn--sm" type="submit">Add</button></form>
      <div class="page__actions"><button class="btn" type="button" data-tp-save>Save tags</button></div>`);
    const draw = () => { $("#tp-list", el).innerHTML = (D().tagDefs || []).map((t) => `<label class="tag-opt"><input type="checkbox" value="${esc(t.name)}" ${sel.has(t.name) ? "checked" : ""}><span class="tag tag--${esc(t.color)}">${esc(t.name)}</span></label>`).join(""); $$("#tp-list input", el).forEach((c) => c.addEventListener("change", () => (c.checked ? sel.add(c.value) : sel.delete(c.value)))); };
    draw();
    DK.bindLabel(conv, el);
    $("#tp-new", el).addEventListener("submit", async (e) => {
      e.preventDefault(); const name = $("#tp-name", el).value.trim(); if (!name) return;
      try { const t = await API.post("/tags", { name, color: $("#tp-color", el).value }); D().tagDefs.push({ ...t, chats: 0 }); sel.add(t.name); $("#tp-name", el).value = ""; draw(); } catch (err) { fail(err); }
    });
    $("[data-tp-save]", el).addEventListener("click", async (e) => busy(e.currentTarget, async () => {
      try { await API.patch(`/conversations/${conv.id}`, { tags: [...sel] }); conv.tags = [...sel]; close(); toast("Tags saved."); API.refresh(); } catch (err) { fail(err); }
    }));
  };

  /* =====================================================================
     COMMENTS: every comment from every page, filtered, with bulk actions
     ===================================================================== */
  const cm = { sel: new Set(), filters: null, showSettings: false };
  const STATE_TABS = [["all", "All"], ["review", "Needs review"], ["new", "Waiting"], ["replied", "Answered"], ["hidden", "Hidden"]];
  SCREENS.comments = async (r) => {
    const q = r.q, state = q.get("s") || "all", cat = q.get("cat") || "", chId = q.get("ch") || "", term = q.get("q") || "";
    const qs = new URLSearchParams({ state, ...(cat ? { category: cat } : {}), ...(chId ? { channelId: chId } : {}), ...(term ? { q: term } : {}), limit: "60" });
    if (!main().querySelector(".cm-page")) loading("Loading comments");
    let feed;
    try { [feed, cm.filters] = await Promise.all([API.get(`/comments/feed?${qs}`), cm.filters ? cm.filters : API.get("/comments/filters")]); } catch (e) { fail(e); return; }
    if (stale("comments")) return;
    const link = (patch) => { const p = new URLSearchParams(q); Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k))); const s = p.toString(); return `#/comments${s ? "?" + s : ""}`; };
    cm.sel = new Set([...cm.sel].filter((id) => feed.items.some((k) => k.id === id)));
    main().innerHTML = `<div class="page cm-page">
      ${head("Comments", "Every comment from your Facebook pages, Instagram, TikTok and YouTube. The filter hides phone numbers, links, bad words and spam before anyone sees them, and the AI answers the rest.", `<button class="btn btn--quiet btn--sm" type="button" data-cm-settings aria-expanded="${cm.showSettings}">${icon("i-filter", 14)}Filter settings</button>`)}
      <div class="tabs" role="tablist" aria-label="Filter by state">${STATE_TABS.map(([k, l]) => `<a class="tab" role="tab" href="${link({ s: k === "all" ? "" : k, cat: "" })}" aria-selected="${state === k}">${l}<span class="fig">${feed.counts[k] || 0}</span></a>`).join("")}</div>
      <div class="cm-layout ${cm.showSettings ? "with-settings" : ""}">
        <aside class="cm-side" aria-label="Filters">
          <div class="field"><label class="visually-hidden" for="cm-q">Search comments</label><input id="cm-q" class="input" type="search" placeholder="Search words or names" value="${esc(term)}"></div>
          <h3 class="h-xs">Pages and accounts</h3>
          <ul class="facet"><li><a href="${link({ ch: "" })}" ${!chId ? 'aria-current="true"' : ""}>All pages<span class="fig">${feed.channels.reduce((n, c) => n + c.count, 0)}</span></a></li>${feed.channels.map((c) => `<li><a href="${link({ ch: c.id })}" ${chId === c.id ? 'aria-current="true"' : ""}>${chBadge(c.type, c.name)}<span class="fig">${c.count}</span></a></li>`).join("")}</ul>
          <h3 class="h-xs">What it is about</h3>
          <ul class="facet"><li><a href="${link({ cat: "" })}" ${!cat ? 'aria-current="true"' : ""}>Everything</a></li>${feed.categories.map((c) => `<li><a href="${link({ cat: c.category })}" ${cat === c.category ? 'aria-current="true"' : ""}>${esc(c.category)}<span class="fig">${c.count}</span></a></li>`).join("")}</ul>
        </aside>
        <section class="cm-main" aria-label="Comments">
          <div class="cm-bulk" ${cm.sel.size ? "" : "hidden"}><span><span class="fig" id="cm-n">${cm.sel.size}</span> selected</span><button class="btn btn--quiet btn--sm" type="button" data-bulk="ai">Let the AI reply</button><button class="btn btn--plain btn--sm" type="button" data-bulk="reply">Reply to all</button><button class="btn btn--plain btn--sm" type="button" data-bulk="hide">Hide</button><button class="btn btn--plain btn--sm" type="button" data-bulk="unhide">Show</button><button class="btn btn--plain btn--sm" type="button" data-bulk="lead">Mark as leads</button><button class="btn btn--plain btn--sm" type="button" data-bulk-clear>Clear</button></div>
          ${feed.items.length ? `<label class="check cm-all"><input type="checkbox" id="cm-all" ${cm.sel.size && cm.sel.size === feed.items.length ? "checked" : ""}>Select all ${feed.items.length}</label><ul class="cm-list">${feed.items.map(commentCard).join("")}</ul>` : `<div class="empty"><h2>No comments here</h2><p>${state === "review" ? "Nothing waits for you. Complaints and comments the AI is unsure about land here." : state === "hidden" ? "Comments the filter hides (phone numbers, links, bad words, spam) land here so you can show one again." : "Try another page or filter."}</p></div>`}
        </section>
        ${cm.showSettings ? `<aside class="desk-panel cm-settings" aria-label="Filter settings">${filterSettingsHtml(cm.filters)}</aside>` : ""}
      </div></div>`;
    bindComments(r, feed);
  };
  function commentCard(k) {
    const by = k.repliedBy === "AI" ? "AI replied" : k.repliedBy === "HUMAN" ? "You replied" : k.repliedBy === "SYSTEM" ? "No reply needed" : "Replied";
    const stateChip = { HIDDEN: `<span class="chip chip--quiet">${icon("i-eye-off", 12)}Hidden</span>`, REVIEW: `<span class="chip chip--warn">Needs you</span>`, NEW: `<span class="chip">Waiting for the AI</span>` }[k.state] || "";
    return `<li class="cm ${k.state === "HIDDEN" ? "is-hidden" : ""}" data-state="${k.state}">
      <input type="checkbox" class="cm__pick" data-pick="${k.id}" ${cm.sel.has(k.id) ? "checked" : ""} aria-label="Select comment by ${esc(k.name)}">
      <span class="avatar" aria-hidden="true">${esc(k.initials)}</span>
      <div class="cm__body">
        <div class="cm__head"><strong>${esc(k.name)}</strong><span class="muted">${ago(k.createdAt)}</span>${chBadge(k.post.channel.type, k.post.channel.name)}${k.category ? `<span class="chip">${esc(k.category)}</span>` : ""}${stateChip}</div>
        <p class="cm__post muted">On “${esc(k.post.title)}”${k.post.url ? ` <a href="${esc(k.post.url)}" target="_blank" rel="noopener" aria-label="Open the post">${icon("i-ext", 12)}</a>` : ""}</p>
        <p class="cm__text" ${k.lang ? `lang="${esc(k.lang)}"` : ""}>${esc(k.text)}</p>
        ${k.filterReason ? `<p class="cm__reason">${icon(k.state === "HIDDEN" ? "i-eye-off" : "i-filter", 12)}${esc(k.filterReason)}</p>` : ""}
        ${k.reply ? `<div class="comment__reply"><span>${by}</span>${esc(k.reply)}</div>` : k.repliedBy === "SYSTEM" ? `<p class="muted cm__reason">${by}</p>` : ""}
        <div class="cm__act">${k.state === "HIDDEN" ? `<button class="btn btn--plain btn--sm" type="button" data-c="unhide" data-id="${k.id}">Show again</button>` : `<button class="btn btn--plain btn--sm" type="button" data-c="reply" data-id="${k.id}">Reply</button>${k.state !== "REPLIED" ? `<button class="btn btn--quiet btn--sm" type="button" data-c="ai" data-id="${k.id}">Let the AI reply</button>` : ""}<button class="btn btn--plain btn--sm" type="button" data-c="hide" data-id="${k.id}">Hide</button>`}<button class="btn btn--plain btn--sm" type="button" data-c="lead" data-id="${k.id}">Mark as lead</button></div>
        <form class="cm__reply" id="rf-${k.id}" hidden><label class="visually-hidden" for="rt-${k.id}">Reply to ${esc(k.name)}</label><textarea id="rt-${k.id}" class="textarea" rows="2" placeholder="Write a public reply"></textarea><div class="dk-row"><button class="btn btn--sm" type="submit">Post reply</button><button class="btn btn--plain btn--sm" type="button" data-rcancel="${k.id}">Cancel</button></div></form>
      </div></li>`;
  }
  const f2l = (a) => (a || []).join(", ");
  const l2a = (s) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  function filterSettingsHtml(f) {
    const t = (key, label, help) => `<label class="check check--block"><input type="checkbox" data-fk="${key}" ${f[key] ? "checked" : ""}><span><strong>${label}</strong>${help ? `<span class="muted">${help}</span>` : ""}</span></label>`;
    return `<div class="panel-head"><div><span class="muted">Runs on every new comment, before the AI</span><h2>Comment filter</h2></div><button class="btn btn--plain btn--sm" type="button" data-cm-settings>Close</button></div>
      <form class="dk-form" id="cf-form">
        ${t("hidePhones", "Hide phone numbers", "Protects the customer; other sellers cannot copy the number.")}
        ${t("phoneToLead", "Save the number as a lead", "Adds the person to Leads with the number.")}
        <div class="field"><label for="cf-dm">Private message after hiding a number</label><textarea id="cf-dm" class="textarea" rows="2" data-fs="phoneDm">${esc(f.phoneDm)}</textarea><span class="field__help">{name} is the person's first name. Empty sends nothing.</span></div>
        ${t("hideLinks", "Hide links", "Other shops' pages, scam links.")}
        ${t("hideProfanity", "Hide bad language", "Bangla, Banglish and English.")}
        ${t("hideSpam", "Hide spam", "“Inbox me”, “earn money”, page promotions.")}
        ${t("complaintsToReview", "Send complaints to a person", "“Fake”, “taka ferot”: the AI does not answer these in public.")}
        ${t("skipTagOnly", "No reply to tags and emoji", "Comments that only tag friends or are only emoji.")}
        ${t("hideCompetitors", "Hide competitor names")}
        <div class="field"><label for="cf-comp">Competitors</label><textarea id="cf-comp" class="textarea" rows="2" data-fl="competitors" placeholder="Shop names, separated by commas">${esc(f2l(f.competitors))}</textarea></div>
        <div class="field"><label for="cf-block">Always hide</label><textarea id="cf-block" class="textarea" rows="2" data-fl="blockWords" placeholder="Words or phrases">${esc(f2l(f.blockWords))}</textarea></div>
        <div class="field"><label for="cf-allow">Never hide</label><textarea id="cf-allow" class="textarea" rows="2" data-fl="allowWords" placeholder="Your brand or product names">${esc(f2l(f.allowWords))}</textarea><span class="field__help">A comment with one of these stays up even if it has a link or number.</span></div>
        <div class="page__actions"><button class="btn btn--sm" type="submit">Save filter</button><button class="btn btn--plain btn--sm" type="button" data-cf-rerun title="Check the last two weeks of waiting comments again">Apply to recent comments</button></div>
      </form>
      <div class="cf-test"><h3 class="h-xs">Try a comment</h3><form class="row-input" id="cf-test"><label class="visually-hidden" for="cf-t">Comment text</label><input id="cf-t" class="input" placeholder="e.g. dam koto? 01712345678"><button class="btn btn--quiet btn--sm" type="submit">Check</button></form><div id="cf-out" aria-live="polite"></div></div>`;
  }
  function readFilterForm(root) {
    const out = {};
    $$("[data-fk]", root).forEach((c) => (out[c.dataset.fk] = c.checked));
    $$("[data-fs]", root).forEach((c) => (out[c.dataset.fs] = c.value));
    $$("[data-fl]", root).forEach((c) => (out[c.dataset.fl] = l2a(c.value)));
    return out;
  }
  function bindComments(r, feed) {
    const m = main();
    const reload = () => SCREENS.comments(U().parse());
    $$("[data-cm-settings]", m).forEach((b) => b.addEventListener("click", () => { cm.showSettings = !cm.showSettings; reload(); }));
    const s = $("#cm-q", m);
    s.addEventListener("input", U().debounce(() => { const p = new URLSearchParams(r.q); s.value ? p.set("q", s.value) : p.delete("q"); location.replace(`#/comments?${p}`); }, 350));
    const bulkBar = $(".cm-bulk", m);
    const syncBulk = () => { bulkBar.hidden = !cm.sel.size; $("#cm-n", m).textContent = cm.sel.size; };
    $$("[data-pick]", m).forEach((c) => c.addEventListener("change", () => { c.checked ? cm.sel.add(c.dataset.pick) : cm.sel.delete(c.dataset.pick); syncBulk(); }));
    $("#cm-all", m)?.addEventListener("change", (e) => { feed.items.forEach((k) => (e.target.checked ? cm.sel.add(k.id) : cm.sel.delete(k.id))); $$("[data-pick]", m).forEach((c) => (c.checked = e.target.checked)); syncBulk(); });
    $("[data-bulk-clear]", m).addEventListener("click", () => { cm.sel.clear(); $$("[data-pick]", m).forEach((c) => (c.checked = false)); syncBulk(); });
    $$("[data-bulk]", m).forEach((b) => b.addEventListener("click", async () => {
      const action = b.dataset.bulk; let text;
      if (action === "reply") { text = (prompt(`Public reply to ${cm.sel.size} comments`) || "").trim(); if (!text) return; }
      await busy(b, async () => {
        try { const res = await API.post("/comments/bulk", { ids: [...cm.sel], action, text }); toast(`${res.ok} done${res.failed ? `, ${res.failed} could not: ${res.errors[0]}` : ""}.`); cm.sel.clear(); reload(); } catch (err) { fail(err); }
      });
    }));
    $$("[data-c]", m).forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.id, act = b.dataset.c;
      if (act === "reply") { const f = $(`#rf-${id}`, m); f.hidden = false; $("textarea", f).focus(); return; }
      await busy(b, async () => {
        try { await API.post(`/comments/${id}/${act}`, {}); toast({ hide: "Comment hidden.", unhide: "Comment shown again.", ai: "The AI is replying.", lead: "Added to Leads." }[act] || "Done."); reload(); } catch (err) { fail(err); }
      });
    }));
    $$(".cm__reply", m).forEach((f) => {
      const id = f.id.slice(3);
      f.addEventListener("submit", async (e) => { e.preventDefault(); const text = $("textarea", f).value.trim(); if (!text) return; try { await API.post(`/comments/${id}/reply`, { text }); toast("Reply posted."); reload(); } catch (err) { fail(err); } });
      $(`[data-rcancel="${id}"]`, f).addEventListener("click", () => (f.hidden = true));
    });
    const cf = $("#cf-form", m);
    if (cf) {
      cf.addEventListener("submit", async (e) => { e.preventDefault(); try { cm.filters = await API.put("/comments/filters", readFilterForm(cf)); toast("Filter saved. New comments use it right away."); } catch (err) { fail(err); } });
      $("[data-cf-rerun]", m).addEventListener("click", async (e) => busy(e.currentTarget, async () => { try { cm.filters = await API.put("/comments/filters", readFilterForm(cf)); const res = await API.post("/comments/filters/rerun", {}); toast(`Checked ${res.checked} waiting comments, hid ${res.hidden}.`); reload(); } catch (err) { fail(err); } }));
      $("#cf-test", m).addEventListener("submit", async (e) => {
        e.preventDefault(); const text = $("#cf-t", m).value.trim(); if (!text) return;
        try {
          const res = await API.post("/comments/filters/test", { text, settings: readFilterForm(cf) });
          const what = { hide: "Hidden", review: "Sent to you", skip: "Left alone, no reply", pass: "Answered by your rules and the AI" }[res.action];
          $("#cf-out", m).innerHTML = `<div class="cf-result cf-result--${res.action}"><strong>${what}</strong><span>${esc(res.category)}${res.reason ? ` · ${esc(res.reason)}` : ""}${res.phone ? ` · number ${esc(res.phone)} saved as a lead` : ""}</span>${res.signals.length ? `<span class="muted">Found: ${esc(res.signals.join(", "))}</span>` : ""}</div>`;
        } catch (err) { fail(err); }
      });
    }
  }

  /* =====================================================================
     CHANNELS: every platform the backend can connect (GET /channels/platforms), many accounts each
     ===================================================================== */
  const GROUPS = ["Chat and social", "Video", "Social", "Professional and local", "Community"];
  const platformOf = (type) => (D().platforms || []).find((p) => p.type === type);
  let oauthBack = null;
  const platIcon = (p, s = 22) => `<span class="chn__icon" style="color:${esc(p.color)}">${icon(p.icon, s)}</span>`;
  SCREENS.channels = async (r) => {
    loading("Loading channels");
    let ov;
    try { ov = await API.get("/channels/overview"); } catch (e) { fail(e); return; }
    if (stale("channels")) return;
    // Back from a platform's login page: say how it went, then tidy the address.
    const q = (r && r.q) || new URLSearchParams();
    if (q.get("connected") || q.get("oauthError")) {
      oauthBack = { t: Date.now(), ...(q.get("connected") ? { ok: true, type: q.get("connected"), n: +q.get("n") || 1, names: q.get("names") || "" } : { ok: false, error: q.get("oauthError") }) };
      history.replaceState(null, "", "#/channels");
      API.refresh();
    }
    // Shown for a minute, so the refresh that follows a new connection does not wipe it.
    const back = oauthBack && Date.now() - oauthBack.t < 60_000 ? oauthBack : null;
    const byGroup = GROUPS.map((g) => [g, ov.platforms.filter((p) => p.group === g)]).filter(([, l]) => l.length);
    main().innerHTML = `<div class="page">
      ${head("Channels", `Connect as many pages, numbers and accounts as you run, on ${ov.platforms.length} platforms. Chats land in one inbox, and Posts can post to any of them at once.`)}
      ${back ? back.ok ? `<div class="alert alert--ok" role="status">${icon("i-check", 16)}<div><strong>${esc((platformOf(back.type) || {}).label || back.type)} connected</strong><p>${back.n === 1 ? esc(back.names) || "1 account" : `${back.n} accounts${back.names ? `: ${esc(back.names)}` : ""}`}. It can post now.</p></div></div>` : `<div class="alert" role="alert">${icon("i-alert", 16)}<div><strong>Could not connect</strong><p>${esc(back.error)}</p></div></div>` : ""}
      ${ov.live ? "" : `<div class="alert" role="note">${icon("i-alert", 16)}<div><strong>Test mode</strong><p>Nothing is sent to real platforms. Add any platform as a demo to try the inbox and posting.</p></div></div>`}
      ${byGroup.map(([g, list]) => `<section class="chn-sec" aria-label="${esc(g)}"><h2 class="chn-sec__title">${esc(g)}</h2>
        <div class="chn-grid">${list.map((p) => platformCard(p, ov.channels.filter((c) => c.type === p.type))).join("")}</div></section>`).join("")}
      ${(ov.notPossible || []).length ? `<section class="chn-sec chn-no" aria-label="Not possible"><h2 class="chn-sec__title">Not possible yet</h2><p class="muted">These platforms do not let apps post or chat for you, so there is nothing to connect.</p>
        <ul>${ov.notPossible.map((x) => `<li><strong>${esc(x.label)}</strong><span class="muted">${esc(x.why)}</span></li>`).join("")}</ul></section>` : ""}
    </div>`;
    const m = main();
    $$("[data-add]", m).forEach((b) => b.addEventListener("click", () => addChannelDialog(platformOf(b.dataset.add), ov.live)));
    $$("[data-oauth]", m).forEach((b) => b.addEventListener("click", () => busy(b, () => startOauth(b.dataset.oauth))));
    $$("[data-off]", m).forEach((b) => b.addEventListener("click", async () => { const c = ov.channels.find((x) => x.id === b.dataset.off); if (!confirm(`Disconnect ${c.name}? Chats and posts stay in Dakghor, but nothing new comes in or goes out.`)) return; try { await API.del(`/channels/${c.id}`); toast(`${c.name} disconnected.`); SCREENS.channels(); API.refresh(); } catch (err) { fail(err); } }));
    $$("[data-edit]", m).forEach((b) => b.addEventListener("click", () => editChannelDialog(ov.channels.find((x) => x.id === b.dataset.edit))));
  };
  function platformCard(p, list) {
    const can = [p.chat && "Chat", p.comments && "Comments", p.post && "Posting", p.post && p.post.collab && "Collabs"].filter(Boolean);
    const oauth = p.oauth && p.oauth.ready;
    return `<section class="chn" aria-label="${esc(p.label)}" data-type="${p.type}">
      <div class="chn__head">${platIcon(p)}<div><h3>${esc(p.label)}</h3><p class="muted">${esc(p.help)}</p></div>
        <div class="chn__add">${oauth ? `<button class="btn btn--sm" type="button" data-oauth="${p.type}">Connect</button>` : ""}<button class="btn btn--quiet btn--sm" type="button" data-add="${p.type}">${icon("i-plus", 14)}${oauth ? "Paste" : "Add"}</button></div></div>
      <div class="chn__can">${can.map((x) => `<span class="chip chip--quiet">${x}</span>`).join("")}${p.post && p.post.maxChars <= 5000 ? `<span class="chip chip--quiet fig">${p.post.maxChars.toLocaleString("en-IN")} characters</span>` : ""}</div>
      ${list.length ? `<ul class="chn__list">${list.map((c) => `<li class="${c.status === "DISCONNECTED" ? "is-off" : ""}">
        <div><strong>${esc(c.name)}</strong>${c.demo ? ` <span class="chip chip--quiet">Demo</span>` : ""}<span class="muted fig chn__id">${esc(c.externalId)}</span>
          <span class="chn__stats muted">${[p.chat && `${c.chats30d} chats`, p.chat && `${c.orders30d} orders`, p.post && `${c.posts30d} posts`].filter(Boolean).join(" · ")} in 30 days${c.type === "TELEGRAM" ? ` · posts to ${c.postChatId ? esc(c.postChatId) : "no channel yet"}` : ""}${Object.entries(c.settings || {}).filter(([k]) => k !== "postChatId").map(([k, v]) => ` · ${esc(settingLabel(p, k))}: ${esc(choiceLabel(c, k, v))}`).join("")}</span>
          ${(c.needs || []).length && c.status !== "DISCONNECTED" ? `<span class="chn__need">${icon("i-alert", 12)}${esc(c.needs.join(". "))}</span>` : ""}</div>
        ${c.status === "NEEDS_RECONNECT" ? `<button class="pill pill--needs_reconnect" type="button" ${oauth ? `data-oauth="${p.type}"` : `data-add="${p.type}"`}>Reconnect</button>` : `<span class="pill pill--${c.status.toLowerCase()}">${{ CONNECTED: "Connected", DISCONNECTED: "Off" }[c.status] || c.status}</span>`}
        <div class="dk-row"><button class="btn btn--plain btn--sm" type="button" data-edit="${c.id}">${(c.needs || []).length ? "Finish setting up" : "Edit"}</button>${c.status !== "DISCONNECTED" ? `<button class="btn btn--plain btn--sm danger" type="button" data-off="${c.id}">Disconnect</button>` : ""}</div></li>`).join("")}</ul>` : `<p class="muted chn__empty">None connected.</p>`}
    </section>`;
  }
  const settingLabel = (p, key) => key === "postChatId" ? "Telegram channel" : ((p.fields || []).find((f) => f.key === key) || { label: key }).label;
  const choiceLabel = (c, key, v) => (((c.choices || {})[key] || []).find((o) => o.value === v) || { label: v }).label;
  async function startOauth(type) {
    try { const { url } = await API.get(`/channels/oauth/${type}/start`); location.href = url; } catch (err) { fail(err); }
  }
  function addChannelDialog(p, live) {
    if (!p) return;
    const type = p.type;
    const secretish = (f) => f.to === "token" || f.to === "secret";
    const fieldHtml = (f) => `<div class="field"><label for="ad-${esc(f.key)}">${esc(f.label)}${f.optional || f.to === "name" ? ` <span class="muted">(optional)</span>` : ""}</label><input id="ad-${esc(f.key)}" class="input ${f.to === "name" ? "" : "fig"}" data-field="${esc(f.key)}" ${secretish(f) ? 'type="password" autocomplete="off"' : ""} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""} ${!f.optional && f.to !== "name" ? "data-req" : ""} ${f.pattern ? `data-pattern="${esc(f.pattern)}"` : ""}>${f.help ? `<span class="field__help">${esc(f.help)}</span>` : ""}</div>`;
    const oauthBox = p.oauth ? (p.oauth.ready
      ? `<div class="chn-oauth"><button class="btn" type="button" data-oauth-go>${platIcon(p, 18)}Connect with ${esc(p.label)}</button><span class="muted">Sign in on ${esc(p.label)} and pick the accounts. Tokens renew on their own.</span></div><p class="chn-or"><span>or paste the details</span></p>`
      : `<p class="muted dk-note">${icon("i-alert", 14)}One-click “Connect with ${esc(p.label)}” turns on when the ${esc(p.oauth.provider)} app keys are set on the server. Until then, paste the details${live ? "" : " or add a demo"}.</p>`) : "";
    const body = type === "TELEGRAM"
      ? `<div class="field"><label for="ad-tok">Bot token from @BotFather</label><input id="ad-tok" class="input fig" required placeholder="123456:ABC..." autocomplete="off"></div>`
      : type === "WEB"
        ? `<div class="field"><label for="ad-name">Website name</label><input id="ad-name" class="input" required placeholder="shop.example.com"></div>`
        : `${oauthBox}<div id="ad-fields">${p.fields.map(fieldHtml).join("")}</div>
          ${live ? "" : `<label class="check"><input type="checkbox" id="ad-demo" ${p.oauth && p.oauth.ready ? "" : "checked"}>Add as a demo (test mode: nothing to paste, nothing is sent)</label>`}`;
    const foot = `${p.docs ? `<a class="linkish" href="${esc(p.docs)}" target="_blank" rel="noopener">Where to get these ${icon("i-ext", 12)}</a>` : ""}${p.limits ? `<p class="muted dk-note">${esc(p.limits)}</p>` : ""}`;
    const { el, close } = modal(`Add ${esc(p.account)}`, `<form class="dk-form" id="ad-form" novalidate>${body}${foot}<div class="page__actions"><button class="btn" type="submit">Connect</button></div></form><div id="ad-out"></div>`);
    $("[data-oauth-go]", el)?.addEventListener("click", (e) => busy(e.currentTarget, () => startOauth(type)));
    const demoBox = $("#ad-demo", el);
    const syncDemo = () => { const on = !!demoBox?.checked; $$("#ad-fields [data-req]", el).forEach((i) => { i.required = !on; }); $("#ad-fields", el)?.classList.toggle("is-dim", on); };
    demoBox?.addEventListener("change", syncDemo); syncDemo();
    $("#ad-form", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      // Same pattern check as the server (the browser's own pattern attribute reads regexes differently).
      const misfit = $$("[data-field]", el).find((i) => i.value.trim() && i.dataset.pattern && !new RegExp(i.dataset.pattern).test(i.value.trim()));
      if (misfit) { misfit.focus(); toast(`${misfit.closest(".field").querySelector("label").textContent.replace("(optional)", "").trim()} does not look right.`); return; }
      if (!form.checkValidity()) { form.querySelector(":invalid").focus(); toast("Fill in the missing details."); return; }
      const btn = form.querySelector('button[type="submit"]');
      await busy(btn, async () => {
        try {
          if (type === "TELEGRAM") await API.post("/channels/telegram", { botToken: $("#ad-tok", el).value.trim() });
          else if (type === "WEB") { const c = await API.post("/channels/web", { name: $("#ad-name", el).value.trim() }); $("#ad-out", el).innerHTML = `<p>Paste this before &lt;/body&gt; on the website:</p><pre class="code">${esc(c.embed)}</pre>`; toast("Website chat added."); API.refresh(); return; }
          else {
            const fields = Object.fromEntries($$("[data-field]", el).map((i) => [i.dataset.field, i.value.trim()]).filter(([, v]) => v));
            await API.post("/channels/connect", { type, fields, demo: !!demoBox?.checked });
          }
          close(); toast(`${p.label} connected.`); SCREENS.channels(); API.refresh();
        } catch (err) { fail(err); }
      });
    });
  }
  function editChannelDialog(c) {
    const p = platformOf(c.type) || { fields: [] };
    const settings = [...(p.fields || []).filter((f) => f.to === "setting"), ...(c.type === "TELEGRAM" ? [{ key: "postChatId", label: "Telegram channel to post to", placeholder: "@yourshop", help: "Add the bot to the channel as an admin first." }] : [])];
    const val = (k) => (k === "postChatId" ? c.postChatId : (c.settings || {})[k]) || "";
    const settingHtml = (f) => { const opts = (c.choices || {})[f.key]; return `<div class="field" data-set-wrap="${esc(f.key)}"><label for="ce-${esc(f.key)}">${esc(f.label)}</label>${opts && opts.length ? `<select id="ce-${esc(f.key)}" class="select" data-set="${esc(f.key)}"><option value="">Pick one</option>${opts.map((o) => `<option value="${esc(o.value)}" ${o.value === val(f.key) ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>` : `<input id="ce-${esc(f.key)}" class="input fig" data-set="${esc(f.key)}" value="${esc(val(f.key))}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""}>`}${f.help ? `<span class="field__help">${esc(f.help)}</span>` : ""}</div>`; };
    const { el, close } = modal(`Edit ${esc(c.name)}`, `<form class="dk-form" id="ce-form"><div class="field"><label for="ce-name">Name shown in Dakghor</label><input id="ce-name" class="input" value="${esc(c.name)}" required></div>
      ${(c.needs || []).length ? `<p class="dk-note">${icon("i-alert", 14)}${esc(c.needs.join(". "))}.</p>` : ""}
      <div id="ce-settings">${settings.map(settingHtml).join("")}</div>
      ${c.status === "DISCONNECTED" ? `<p class="muted">Add it again from the Add button to turn it back on.</p>` : ""}
      <div class="page__actions"><button class="btn" type="submit">Save</button></div></form>`);
    // Pinterest: the board list comes fresh from Pinterest (or the demo boards in test mode).
    if (c.type === "PINTEREST") API.get(`/channels/${c.id}/choices`).then((ch) => { c.choices = { ...(c.choices || {}), ...ch }; const f = settings.find((x) => x.key === "boardId"); const w = $('[data-set-wrap="boardId"]', el); if (f && w && (ch.boardId || []).length) w.outerHTML = settingHtml(f); }).catch(() => {});
    $("#ce-form", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const vals = Object.fromEntries($$("[data-set]", el).map((i) => [i.dataset.set, i.value.trim() || null]));
      const { postChatId, ...rest } = vals;
      try { await API.patch(`/channels/${c.id}`, { name: $("#ce-name", el).value.trim(), ...(c.type === "TELEGRAM" ? { postChatId: postChatId ?? null } : {}), ...(Object.keys(rest).length ? { settings: rest } : {}) }); close(); toast("Saved."); SCREENS.channels(); API.refresh(); } catch (err) { fail(err); }
    });
  }

  /* =====================================================================
     TEAM AND PAYROLL
     ===================================================================== */
  const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);
  const shiftMonth = (m, k) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const monthNav = (m, href) => `<div class="month-nav"><a class="icon-btn" href="${href(shiftMonth(m, -1))}" aria-label="Previous month">${icon("i-back", 16)}</a><strong>${monthName(m)}</strong>${m < thisMonth() ? `<a class="icon-btn" href="${href(shiftMonth(m, 1))}" aria-label="Next month" style="transform:scaleX(-1)">${icon("i-back", 16)}</a>` : `<span class="icon-btn" aria-hidden="true"></span>`}</div>`;
  const PAY = { cash: "Cash", bkash: "bKash", nagad: "Nagad", bank: "Bank" };

  SCREENS.team = async (r) => {
    const tab = r.q.get("t") || "people", month = r.q.get("m") || thisMonth();
    loading("Loading your team");
    let team, pay;
    try { [team, pay] = await Promise.all([API.get("/team/employees?all=true"), tab === "payroll" ? API.get(`/team/payroll?month=${month}`) : null]); }
    catch (e) { if (!stale("team")) main().innerHTML = `<div class="page"><div class="empty"><h2>Team and payroll needs the admin role</h2><p>${esc(e.message)}</p></div></div>`; return; }
    if (stale("team")) return;
    const active = team.employees.filter((e) => e.active);
    const monthly = active.reduce((n, e) => n + (e.salaryType === "monthly" ? e.baseSalaryPaisa : e.baseSalaryPaisa * 26) + e.allowancePaisa, 0);
    main().innerHTML = `<div class="page">
      ${head("Team and payroll", "Everyone who works for the shop, what they earn, advances, and each month's salaries. Paid salaries go into Monthly books by themselves.", `<button class="btn btn--sm" type="button" data-add-emp>${icon("i-plus", 14)}Add person</button>`)}
      <div class="tabs" role="tablist"><a class="tab" role="tab" href="#/team" aria-selected="${tab === "people"}">People<span class="fig">${active.length}</span></a><a class="tab" role="tab" href="#/team?t=payroll&m=${month}" aria-selected="${tab === "payroll"}">Payroll</a></div>
      ${tab === "people" ? peopleHtml(team, monthly) : payrollHtml(pay, month)}
    </div>`;
    bindTeam(team, pay, month);
  };
  function peopleHtml(team, monthly) {
    if (!team.employees.length) return `<div class="empty"><h2>No one added yet</h2><p>Add the people who work for you: salary, allowance and commission per delivered order. Then make payroll each month in one click.</p></div>`;
    const owed = team.employees.reduce((n, e) => n + e.advanceOwedPaisa, 0);
    return `<dl class="kpis"><div><dt>People on the team</dt><dd class="fig">${team.employees.filter((e) => e.active).length}</dd></div><div><dt>Salaries a month, about</dt><dd class="fig">${tk(monthly)}</dd></div><div><dt>Advances still owed</dt><dd class="fig">${tk(owed)}</dd></div><div><dt>This month</dt><dd>${monthName(team.month)}</dd></div></dl>
      <div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th class="num">Salary</th><th class="num hide-sm">Allowance</th><th class="num hide-sm">Commission</th><th class="num hide-sm">Orders this month</th><th class="num">Advance owed</th><th></th></tr></thead><tbody>
      ${team.employees.map((e) => `<tr class="${e.active ? "" : "is-off"}"><td><strong>${esc(e.name)}</strong>${e.active ? "" : ` <span class="chip chip--quiet">Left ${e.leftAt ? day(e.leftAt) : ""}</span>`}<br><span class="muted">${esc([e.title, e.department].filter(Boolean).join(", ") || "No title")}${e.payMethod ? ` · paid by ${PAY[e.payMethod] || e.payMethod}` : ""}${e.userId ? ` · ${icon("i-link", 11)}${esc((team.members.find((m) => m.userId === e.userId) || {}).name || "login")}` : ""}</span></td>
        <td class="num fig">${tk(e.baseSalaryPaisa)}<span class="muted">${e.salaryType === "daily" ? " / day" : " / month"}</span></td>
        <td class="num fig hide-sm">${e.allowancePaisa ? tk(e.allowancePaisa) : "–"}</td>
        <td class="num fig hide-sm">${e.commissionPerOrderPaisa ? `${tk(e.commissionPerOrderPaisa)}<span class="muted"> / order</span>` : "–"}</td>
        <td class="num fig hide-sm">${e.userId ? `${e.deliveredThisMonth} <span class="muted">of ${e.ordersThisMonth}</span>` : `<span class="muted">No login</span>`}</td>
        <td class="num fig">${e.advanceOwedPaisa ? tk(e.advanceOwedPaisa) : "–"}</td>
        <td class="num"><div class="dk-row dk-row--end"><button class="btn btn--plain btn--sm" type="button" data-adv="${e.id}">Advance</button><button class="btn btn--plain btn--sm" type="button" data-edit-emp="${e.id}">Edit</button></div></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function payrollHtml(p, month) {
    const href = (m) => `#/team?t=payroll&m=${m}`;
    const nav = monthNav(month, href);
    if (!p.run) return `${nav}<div class="empty"><h2>No payroll for ${monthName(month)} yet</h2><p>Dakghor works out every salary: part months for people who joined or left, days for daily workers, commission on delivered orders, and advances to take back. You can change anything before approving.</p>
      <form class="row-input pr-make" id="pr-make"><label for="pr-days">Working days</label><input id="pr-days" class="input fig" type="number" min="1" max="31" value="26"><button class="btn" type="submit">Make payroll for ${monthName(month)}</button></form></div>
      ${p.history.length ? historyHtml(p.history) : ""}`;
    const draft = p.run.status === "draft", approved = p.run.status === "approved";
    const t = p.totals;
    const inp = (s, key, val, step = 1) => draft ? `<input class="input input--cell fig" type="number" min="0" step="${step}" value="${val}" data-slip="${s.id}" data-k="${key}" aria-label="${key} for ${esc(s.name)}">` : `<span class="fig">${val || "–"}</span>`;
    return `${nav}
      <div class="pr-status"><span class="pill pill--${p.run.status}">${{ draft: "Draft: you can still change it", approved: "Approved: ready to pay", paid: "Paid" }[p.run.status]}</span><span class="muted">${p.run.workingDays} working days</span>
        <span class="spacer"></span>
        ${draft ? `<button class="btn btn--plain btn--sm" type="button" data-pr="recalculate">Recalculate</button><button class="btn btn--plain btn--sm danger" type="button" data-pr="delete">Delete draft</button><button class="btn btn--sm" type="button" data-pr="approve">Approve</button>` : ""}
        ${approved ? `${t.paid ? "" : `<button class="btn btn--plain btn--sm" type="button" data-pr="draft">Back to draft</button>`}<select class="select select--sm" id="pr-method" aria-label="Pay by">${Object.entries(PAY).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select><button class="btn btn--sm" type="button" data-pr="pay-all">Pay everyone</button>` : ""}
      </div>
      <dl class="kpis"><div><dt>People</dt><dd class="fig">${t.people}</dd></div><div><dt>Total salaries (cost)</dt><dd class="fig">${tk(t.grossPaisa)}</dd></div><div><dt>Advances taken back</dt><dd class="fig">${tk(t.advancePaisa)}</dd></div><div><dt>Take-home to pay</dt><dd class="fig">${tk(t.netPaisa)}</dd></div><div><dt>Paid</dt><dd class="fig">${t.paid} <small class="muted">of ${t.people}</small></dd></div></dl>
      <div class="table-wrap"><table class="table pr-table"><thead><tr><th>Name</th><th class="num">Basic</th><th class="num">Absent days</th><th class="num">Allowance</th><th class="num">Commission</th><th class="num">Bonus ৳</th><th class="num">Deduction ৳</th><th class="num">Advance ৳</th><th class="num">Take-home</th><th></th></tr></thead><tbody>
      ${p.payslips.map((s) => `<tr><td><strong>${esc(s.name)}</strong><br><span class="muted">${esc(s.title || "")}${s.salaryType === "daily" ? ` · ${draft ? "" : `${s.daysWorked} days`}` : ""}</span>${s.salaryType === "daily" && draft ? `<label class="pr-days">Days ${inp(s, "daysWorked", s.daysWorked)}</label>` : ""}</td>
        <td class="num fig">${tk(s.basePaisa)}</td>
        <td class="num">${s.salaryType === "daily" ? "–" : inp(s, "absentDays", s.absentDays, 0.5)}${s.absentDeductionPaisa ? `<br><span class="muted fig">−${tkPlain(s.absentDeductionPaisa)}</span>` : ""}</td>
        <td class="num fig">${s.allowancePaisa ? tk(s.allowancePaisa) : "–"}</td>
        <td class="num fig">${s.commissionPaisa ? `${tk(s.commissionPaisa)}<br><span class="muted">${s.commissionOrders} orders</span>` : "–"}</td>
        <td class="num">${inp(s, "bonus", s.bonusPaisa / 100)}</td>
        <td class="num">${inp(s, "deduction", s.deductionPaisa / 100)}</td>
        <td class="num">${inp(s, "advance", s.advancePaisa / 100)}</td>
        <td class="num fig"><strong>${tk(s.netPaisa)}</strong><br><span class="muted">cost ${tkPlain(s.grossPaisa)}</span></td>
        <td class="num"><div class="dk-row dk-row--end">${s.paidAt ? `<span class="chip chip--ok">${icon("i-check", 12)}Paid ${day(s.paidAt)}</span>` : approved ? `<button class="btn btn--quiet btn--sm" type="button" data-pay="${s.id}">Pay</button>` : ""}<button class="btn btn--plain btn--sm" type="button" data-print="${s.id}">Payslip</button></div></td></tr>`).join("")}
      </tbody></table></div>
      ${p.history.length ? historyHtml(p.history) : ""}`;
  }
  const historyHtml = (h) => `<section><h2 class="h-sm">Past months</h2><table class="table"><thead><tr><th>Month</th><th>Status</th><th class="num">People</th><th class="num">Salaries</th><th class="num">Take-home</th></tr></thead><tbody>${h.map((x) => `<tr data-href="#/team?t=payroll&m=${x.month}"><td><a href="#/team?t=payroll&m=${x.month}">${monthName(x.month)}</a></td><td><span class="pill pill--${x.status}">${x.status}</span></td><td class="num fig">${x.people}</td><td class="num fig">${tk(x.grossPaisa)}</td><td class="num fig">${tk(x.netPaisa)}</td></tr>`).join("")}</tbody></table></section>`;
  function employeeDialog(team, e) {
    const v = e || { salaryType: "monthly", baseSalaryPaisa: 0, allowancePaisa: 0, commissionPerOrderPaisa: 0 };
    const { el, close } = modal(e ? `Edit ${esc(e.name)}` : "Add a person", `<form class="dk-form" id="emp-form">
      <div class="two"><div class="field"><label for="em-name">Name</label><input id="em-name" class="input" required value="${esc(v.name || "")}"></div><div class="field"><label for="em-title">Job</label><input id="em-title" class="input" value="${esc(v.title || "")}" placeholder="Customer care, packing, delivery"></div></div>
      <div class="two"><div class="field"><label for="em-phone">Phone</label><input id="em-phone" class="input fig" value="${esc(v.phone || "")}"></div><div class="field"><label for="em-join">Joined</label><input id="em-join" class="input" type="date" value="${v.joinedAt ? new Date(v.joinedAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)}"></div></div>
      <div class="three"><div class="field"><label for="em-type">Paid</label><select id="em-type" class="select"><option value="monthly" ${v.salaryType === "monthly" ? "selected" : ""}>Monthly</option><option value="daily" ${v.salaryType === "daily" ? "selected" : ""}>Per day</option></select></div>
        <div class="field"><label for="em-base">Salary ৳</label><input id="em-base" class="input fig" inputmode="decimal" value="${v.baseSalaryPaisa / 100 || ""}" required></div>
        <div class="field"><label for="em-allow">Allowance ৳ a month</label><input id="em-allow" class="input fig" inputmode="decimal" value="${v.allowancePaisa / 100 || ""}" placeholder="0"></div></div>
      <div class="two"><div class="field"><label for="em-user">Dakghor login</label><select id="em-user" class="select"><option value="">None</option>${team.members.map((m) => `<option value="${m.userId}" ${m.userId === v.userId ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select><span class="field__help">Links the orders they place in chat to their commission.</span></div>
        <div class="field"><label for="em-com">Commission ৳ per delivered order</label><input id="em-com" class="input fig" inputmode="decimal" value="${v.commissionPerOrderPaisa / 100 || ""}" placeholder="0"></div></div>
      <div class="two"><div class="field"><label for="em-pm">Pay by</label><select id="em-pm" class="select"><option value="">Not set</option>${Object.entries(PAY).map(([k, l]) => `<option value="${k}" ${k === v.payMethod ? "selected" : ""}>${l}</option>`).join("")}</select></div><div class="field"><label for="em-acc">bKash, Nagad or bank account</label><input id="em-acc" class="input fig" value="${esc(v.payAccount || "")}"></div></div>
      <div class="page__actions"><button class="btn" type="submit">${e ? "Save" : "Add person"}</button>${e ? (e.active ? `<button class="btn btn--plain danger" type="button" data-left>Mark as left</button>` : `<button class="btn btn--plain" type="button" data-back>Back on the team</button>`) : ""}</div></form>`, { wide: true });
    $("#emp-form", el).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const body = { name: $("#em-name", el).value.trim(), title: $("#em-title", el).value.trim() || null, phone: $("#em-phone", el).value.trim() || null, joinedAt: $("#em-join", el).value || undefined, salaryType: $("#em-type", el).value, baseSalary: Number($("#em-base", el).value) || 0, allowance: Number($("#em-allow", el).value) || 0, userId: $("#em-user", el).value || null, commissionPerOrder: Number($("#em-com", el).value) || 0, payMethod: $("#em-pm", el).value || null, payAccount: $("#em-acc", el).value.trim() || null };
      try { e ? await API.patch(`/team/employees/${e.id}`, body) : await API.post("/team/employees", body); close(); toast(e ? "Saved." : `${body.name} added.`); SCREENS.team(U().parse()); } catch (err) { fail(err); }
    });
    $("[data-left]", el)?.addEventListener("click", async () => { if (!confirm(`Mark ${e.name} as left today? Past payslips stay.`)) return; try { await API.patch(`/team/employees/${e.id}`, { active: false }); close(); SCREENS.team(U().parse()); } catch (err) { fail(err); } });
    $("[data-back]", el)?.addEventListener("click", async () => { try { await API.patch(`/team/employees/${e.id}`, { active: true }); close(); SCREENS.team(U().parse()); } catch (err) { fail(err); } });
  }
  function bindTeam(team, pay, month) {
    const m = main(), reload = () => SCREENS.team(U().parse());
    $("[data-add-emp]", m).addEventListener("click", () => employeeDialog(team));
    $$("[data-edit-emp]", m).forEach((b) => b.addEventListener("click", () => employeeDialog(team, team.employees.find((e) => e.id === b.dataset.editEmp))));
    $$("[data-adv]", m).forEach((b) => b.addEventListener("click", () => {
      const e = team.employees.find((x) => x.id === b.dataset.adv);
      const { el, close } = modal(`Advance for ${esc(e.name)}`, `<form class="dk-form" id="adv-form"><div class="two"><div class="field"><label for="ad-amt">Amount ৳</label><input id="ad-amt" class="input fig" inputmode="decimal" required></div><div class="field"><label for="ad-date">Given on</label><input id="ad-date" class="input" type="date" value="${new Date().toISOString().slice(0, 10)}"></div></div><div class="field"><label for="ad-note">Note</label><input id="ad-note" class="input" placeholder="Eid, medical..."></div><p class="muted dk-note">It is taken back from the next payroll by itself. You can change how much on the payslip.</p><div class="page__actions"><button class="btn" type="submit">Record advance</button></div></form>
        ${e.advances.length ? `<h3 class="h-xs">Earlier advances</h3><ul class="mini-list">${e.advances.map((a) => `<li><span>${day(a.givenAt)}</span><span class="muted">${esc(a.note || "")}</span><span class="fig">${tk(a.amountPaisa)}</span>${a.recovered ? `<span class="chip chip--ok">Taken back</span>` : `<button class="icon-btn" type="button" data-del-adv="${a.id}" aria-label="Delete">${icon("i-trash", 14)}</button>`}</li>`).join("")}</ul>` : ""}`);
      $("#adv-form", el).addEventListener("submit", async (ev) => { ev.preventDefault(); try { await API.post(`/team/employees/${e.id}/advances`, { amount: Number($("#ad-amt", el).value), givenAt: $("#ad-date", el).value || undefined, note: $("#ad-note", el).value.trim() || undefined }); close(); toast("Advance recorded."); reload(); } catch (err) { fail(err); } });
      $$("[data-del-adv]", el).forEach((x) => x.addEventListener("click", async () => { try { await API.del(`/team/advances/${x.dataset.delAdv}`); close(); reload(); } catch (err) { fail(err); } }));
    }));
    if (!pay) return;
    $("#pr-make", m)?.addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/team/payroll", { month, workingDays: Number($("#pr-days", m).value) || 26 }); toast(`Payroll for ${monthName(month)} is ready to check.`); reload(); } catch (err) { fail(err); } });
    $$("[data-slip]", m).forEach((inp) => inp.addEventListener("change", async () => {
      const k = inp.dataset.k, v = inp.value === "" ? 0 : Number(inp.value);
      try { await API.patch(`/team/payslips/${inp.dataset.slip}`, { [k]: v }); reload(); } catch (err) { fail(err); }
    }));
    $$("[data-pr]", m).forEach((b) => b.addEventListener("click", async () => {
      const a = b.dataset.pr, id = pay.run.id;
      if (a === "delete" && !confirm("Delete this draft payroll?")) return;
      if (a === "pay-all" && !confirm(`Pay ${pay.totals.people - pay.totals.paid} people ${tkPlain(pay.totals.netPaisa - pay.totals.paidPaisa)} in total? Salaries go into Monthly books.`)) return;
      await busy(b, async () => {
        try {
          if (a === "recalculate") await API.post(`/team/payroll/${id}/recalculate`, {});
          else if (a === "approve") await API.post(`/team/payroll/${id}/status`, { status: "approved" });
          else if (a === "draft") await API.post(`/team/payroll/${id}/status`, { status: "draft" });
          else if (a === "delete") await API.del(`/team/payroll/${id}`);
          else if (a === "pay-all") await API.post(`/team/payroll/${id}/pay-all`, { method: $("#pr-method", m).value });
          toast({ recalculate: "Recalculated.", approve: "Approved. You can pay now.", draft: "Back to draft.", delete: "Draft deleted.", "pay-all": "Everyone is paid." }[a]); reload();
        } catch (err) { fail(err); }
      });
    }));
    $$("[data-pay]", m).forEach((b) => b.addEventListener("click", () => busy(b, async () => { try { await API.post(`/team/payslips/${b.dataset.pay}/pay`, { method: $("#pr-method", m)?.value }); toast("Paid."); reload(); } catch (err) { fail(err); } })));
    $$("[data-print]", m).forEach((b) => b.addEventListener("click", async () => {
      try { const res = await API.raw("GET", `/team/payslips/${b.dataset.print}/print`); const html = await res.text(); const w = window.open("", "_blank"); w.document.write(html); w.document.close(); } catch (err) { fail(err); }
    }));
    $$("tr[data-href]", m).forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
  }

  /* =====================================================================
     MONTHLY BOOKS: profit, costs, losses for one month
     ===================================================================== */
  SCREENS.accounts = async (r) => {
    const month = r.q.get("m") || thisMonth();
    loading("Working out the month");
    let mo, rec, exp;
    const last = month === thisMonth() ? new Date().toLocaleDateString("en-CA") : `${month}-${new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()}`;
    try { [mo, rec, exp] = await Promise.all([API.get(`/accounts/month?month=${month}`), API.get("/costs/recurring"), API.get(`/expenses?from=${month}-01&to=${last}`)]); }
    catch (e) { if (!stale("accounts")) main().innerHTML = `<div class="page"><div class="empty"><h2>Monthly books need the admin role</h2><p>${esc(e.message)}</p></div></div>`; return; }
    if (stale("accounts")) return;
    const pl = mo.pl, net = pl.netProfitPaisa;
    const delta = (cur, prev) => { if (!prev) return ""; const d = ((cur - prev) / Math.abs(prev)) * 100; return `<span class="delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}% vs ${monthName(mo.prev.month).split(" ")[0]}</span>`; };
    const line = (l, v, o = {}) => `<tr class="${o.cls || ""}"><th scope="row">${l}${o.hint ? `<span class="muted">${o.hint}</span>` : ""}</th><td class="num fig">${o.neg && v ? "−" : ""}${tk(Math.abs(v))}</td></tr>`;
    const L = mo.losses;
    main().innerHTML = `<div class="page">
      ${head("Monthly books", "One month on one page: sales, product cost, salaries, bills and one-off spending, and where money was lost. Monthly bills and paid salaries are added by themselves.", monthNav(month, (m) => `#/accounts?m=${m}`))}
      ${mo.partial ? `<p class="muted dk-note">${monthName(month)} is not over yet: figures so far.</p>` : ""}
      <dl class="kpis"><div><dt>Sales</dt><dd class="fig">${tk(pl.revenuePaisa)}</dd>${delta(pl.revenuePaisa, mo.prev.revenuePaisa)}</div><div><dt>Gross profit</dt><dd class="fig">${tk(pl.grossProfitPaisa)}</dd><span class="muted">margin ${pl.grossMarginPct}%</span></div><div><dt>Costs</dt><dd class="fig">${tk(mo.costs.totalPaisa + pl.adSpend.totalPaisa)}</dd><span class="muted">incl. ads ${tkPlain(pl.adSpend.totalPaisa)}</span></div><div class="${net < 0 ? "is-loss" : "is-profit"}"><dt>${net < 0 ? "Net loss" : "Net profit"}</dt><dd class="fig">${net < 0 ? "−" : ""}${tk(Math.abs(net))}</dd>${delta(net, mo.prev.netProfitPaisa)}</div></dl>
      <div class="books">
        <section><h2 class="h-sm">Profit and loss</h2><table class="statement"><tbody>
          ${line("Sales", pl.revenuePaisa, { hint: `${num(pl.orders)} orders` })}
          ${line("Cost of goods sold", pl.cogsPaisa, { neg: true })}
          ${line("Gross profit", pl.grossProfitPaisa, { cls: "sub" })}
          ${line("Delivery charges collected", pl.deliveryIncomePaisa)}
          ${line("Courier fees", pl.courierFeesPaisa, { neg: true })}
          ${line("Returned parcels", pl.returns.courierFeesPaisa, { neg: true, hint: `${pl.returns.orders} returns` })}
          ${line("Ad spend", pl.adSpend.totalPaisa, { neg: true })}
          ${line("Salaries", mo.costs.salaryPaisa, { neg: true, hint: mo.payroll ? `payroll ${mo.payroll.status}${mo.payroll.unpaid ? `, ${mo.payroll.unpaid} unpaid` : ""}` : "no payroll yet" })}
          ${line("Monthly bills", mo.costs.monthlyPaisa, { neg: true, hint: "rent, internet, software" })}
          ${line("Other spending", mo.costs.oneOffPaisa, { neg: true })}
          ${line(net < 0 ? "Net loss" : "Net profit", net, { cls: "total", neg: net < 0 })}
        </tbody></table>
        ${!mo.payroll ? `<p class="dk-note">${icon("i-users", 14)}<a href="#/team?t=payroll&m=${month}">Make payroll for ${monthName(month)}</a> so salaries count here.</p>` : mo.payroll.unpaid ? `<p class="dk-note">${icon("i-users", 14)}${mo.payroll.unpaid} salaries are not paid yet and are not counted. <a href="#/team?t=payroll&m=${month}">Open payroll</a></p>` : ""}
        <h3 class="h-xs">Costs by category</h3><ul class="mini-list">${mo.costs.byCategory.map((c) => `<li><span>${esc(c.category)}</span><span class="fig">${tk(c.amountPaisa)}</span></li>`).join("") || `<li class="muted">No costs this month.</li>`}</ul>
        </section>
        <section><h2 class="h-sm">Where money was lost</h2>
          <dl class="loss">
            <div><dt>Returned parcels</dt><dd class="fig">${L.returnedOrders}<span class="muted"> · ${L.returnRatePct}% of orders</span></dd><p class="muted">${tkPlain(L.returnedValuePaisa)} of sales came back, and ${tkPlain(L.returnCourierFeesPaisa)} courier fees were paid for nothing.</p></div>
            <div><dt>Cancelled orders</dt><dd class="fig">${L.cancelledOrders}</dd></div>
            <div><dt>Discounts given</dt><dd class="fig">${tk(L.discountsPaisa)}</dd></div>
          </dl>
          ${L.belowCost.length ? `<h3 class="h-xs">Sold for less than cost</h3><table class="table"><tbody>${L.belowCost.map((b) => `<tr><td>${esc(b.name)}</td><td class="num fig">${b.quantity}</td><td class="num fig loss-v">−${tk(b.lossPaisa)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Nothing was sold below cost.</p>`}
          ${L.itemsWithoutCost ? `<div class="alert" role="note">${icon("i-alert", 16)}<div><strong>${L.itemsWithoutCost} items have no cost price</strong><p>Their profit is overstated. Add cost prices in Inventory.</p></div></div>` : ""}
          <h3 class="h-xs">Most profitable products</h3><table class="table"><tbody>${pl.topProducts.slice(0, 6).map((t) => `<tr><td>${esc(t.name)}</td><td class="num fig">${t.quantity}</td><td class="num fig">${tk(t.profitPaisa)}</td><td class="num muted">${t.revenuePaisa ? Math.round((t.profitPaisa / t.revenuePaisa) * 100) : 0}%</td></tr>`).join("")}</tbody></table>
        </section>
      </div>
      <section class="expenses"><div class="section-head"><h2 class="h-sm">Monthly bills <span class="muted fig">${tk(rec.monthlyTotalPaisa)} a month</span></h2></div>
        <form class="exp-form" id="rc-form">
          <div class="field"><label for="rc-name">Name</label><input id="rc-name" class="input" required placeholder="Shop rent"></div>
          <div class="field"><label for="rc-cat">Category</label><input id="rc-cat" class="input" list="rc-cats" required placeholder="Rent"><datalist id="rc-cats">${rec.categories.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
          <div class="field"><label for="rc-amt">Amount ৳</label><input id="rc-amt" class="input fig" inputmode="decimal" required></div>
          <div class="field"><label for="rc-day">Day of month</label><input id="rc-day" class="input fig" type="number" min="1" max="31" value="1"></div>
          <button class="btn btn--sm" type="submit">Add bill</button>
        </form>
        <table class="table"><tbody>${rec.items.map((c) => `<tr class="${c.active ? "" : "is-off"}"><td><strong>${esc(c.name)}</strong>${c.vendor ? `<br><span class="muted">${esc(c.vendor)}</span>` : ""}</td><td>${esc(c.category)}</td><td class="muted">Every month on the ${c.dayOfMonth}${["th", "st", "nd", "rd"][c.dayOfMonth % 10 > 3 || [11, 12, 13].includes(c.dayOfMonth) ? 0 : c.dayOfMonth % 10]}, since ${monthName(c.startMonth)}${c.lastPosted ? ` · last added ${monthName(c.lastPosted)}` : ""}</td><td class="num fig">${tk(c.amountPaisa)}</td>
          <td class="num"><div class="dk-row dk-row--end"><label class="switch" title="${c.active ? "On" : "Off"}"><input type="checkbox" data-rc-toggle="${c.id}" ${c.active ? "checked" : ""} aria-label="${esc(c.name)} on or off"><span class="switch__track"></span></label><button class="btn btn--plain btn--sm" type="button" data-rc-edit="${c.id}">Change amount</button><button class="icon-btn" type="button" data-rc-del="${c.id}" aria-label="Delete">${icon("i-trash", 16)}</button></div></td></tr>`).join("") || `<tr><td class="muted">Add rent, electricity, internet and subscriptions once. They are added to every month by themselves.</td></tr>`}</tbody></table>
      </section>
      <section class="expenses"><div class="section-head"><h2 class="h-sm">Spending in ${monthName(month)}</h2></div>
        <form class="exp-form" id="ex-form">
          <div class="field"><label for="ex-cat">Category</label><input id="ex-cat" class="input" list="ex-cats" required placeholder="Packaging"><datalist id="ex-cats">${exp.categories.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
          <div class="field"><label for="ex-amt">Amount ৳</label><input id="ex-amt" class="input fig" inputmode="decimal" required></div>
          <div class="field"><label for="ex-date">Date</label><input id="ex-date" class="input" type="date" value="${last}" min="${month}-01" max="${last}"></div>
          <div class="field"><label for="ex-note">Note</label><input id="ex-note" class="input" placeholder="Optional"></div>
          <button class="btn btn--sm" type="submit">Add cost</button>
        </form>
        <table class="table"><tbody>${exp.items.map((x) => `<tr><td>${day(x.spentAt)}</td><td>${esc(x.category)}</td><td class="muted">${esc(x.note || "")}</td><td><span class="chip chip--quiet">${{ payroll: "Payroll", monthly: "Monthly bill", manual: "One-off" }[x.from]}</span></td><td class="num fig">${tk(x.amountPaisa)}</td><td class="num">${x.from === "payroll" ? "" : `<button class="icon-btn" type="button" data-del-exp="${x.id}" aria-label="${x.from === "monthly" ? "Skip this month" : "Delete"}" title="${x.from === "monthly" ? "Skip this month" : "Delete"}">${icon("i-trash", 16)}</button>`}</td></tr>`).join("") || `<tr><td class="muted">No spending recorded this month.</td></tr>`}</tbody></table>
      </section></div>`;
    const m = main(), reload = () => SCREENS.accounts(U().parse());
    $("#rc-form", m).addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/costs/recurring", { name: $("#rc-name", m).value.trim(), category: $("#rc-cat", m).value.trim(), amount: Number($("#rc-amt", m).value), dayOfMonth: Number($("#rc-day", m).value) || 1 }); toast("Monthly bill added. It is counted from this month."); reload(); } catch (err) { fail(err); } });
    $("#ex-form", m).addEventListener("submit", async (e) => { e.preventDefault(); try { await API.post("/expenses", { category: $("#ex-cat", m).value.trim(), amount: Number($("#ex-amt", m).value), spentAt: $("#ex-date", m).value || undefined, note: $("#ex-note", m).value.trim() || undefined }); toast("Cost added."); reload(); } catch (err) { fail(err); } });
    $$("[data-rc-toggle]", m).forEach((c) => c.addEventListener("change", async () => { try { await API.patch(`/costs/recurring/${c.dataset.rcToggle}`, { active: c.checked }); toast(c.checked ? "On again." : "Stopped. Past months stay."); reload(); } catch (err) { fail(err); } }));
    $$("[data-rc-edit]", m).forEach((b) => b.addEventListener("click", async () => { const c = rec.items.find((x) => x.id === b.dataset.rcEdit); const v = Number(prompt(`New monthly amount for ${c.name} (৳). Months already added keep the old amount.`, c.amountPaisa / 100)); if (!v) return; try { await API.patch(`/costs/recurring/${c.id}`, { amount: v }); reload(); } catch (err) { fail(err); } }));
    $$("[data-rc-del]", m).forEach((b) => b.addEventListener("click", async () => { if (!confirm("Delete this monthly bill? Months already added stay in the books.")) return; try { await API.del(`/costs/recurring/${b.dataset.rcDel}`); reload(); } catch (err) { fail(err); } }));
    $$("[data-del-exp]", m).forEach((b) => b.addEventListener("click", async () => { if (!confirm("Remove this cost?")) return; try { await API.del(`/expenses/${b.dataset.delExp}`); reload(); } catch (err) { fail(err); } }));
  };
})();
