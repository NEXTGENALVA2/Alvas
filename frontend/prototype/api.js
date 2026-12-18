/* Connects the Dakghor prototype to the backend.
   Signs in, loads every screen's data from the API into window.DATA (the shape app.js already draws),
   exposes window.API for actions, and reloads on realtime events. */
(() => {
  const BASE = (window.DAKGHOR_API || "http://localhost:4000").replace(/\/$/, "");
  const API_URL = BASE + "/api/v1";
  const store = {
    get token() { return localStorage.getItem("dk_token"); },
    set token(v) { v ? localStorage.setItem("dk_token", v) : localStorage.removeItem("dk_token"); },
    get ws() { return localStorage.getItem("dk_ws"); },
    set ws(v) { v ? localStorage.setItem("dk_ws", v) : localStorage.removeItem("dk_ws"); },
  };

  // ---------- HTTP ----------
  async function call(method, path, body, raw) {
    const headers = { authorization: `Bearer ${store.token}`, "x-workspace-id": store.ws || "" };
    if (body !== undefined) headers["content-type"] = "application/json";
    let res = await fetch(API_URL + path, { method, headers, credentials: "include", body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 401 && path !== "/auth/refresh") {
      // Access token expired: refresh once with the httpOnly cookie, then retry.
      const r = await fetch(API_URL + "/auth/refresh", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
      if (r.ok) {
        store.token = (await r.json()).accessToken;
        return call(method, path, body, raw);
      }
      store.token = null;
      location.reload();
    }
    if (raw) return res;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.message || `Request failed (${res.status})`); e.status = res.status; throw e; }
    return data;
  }
  const get = (p) => call("GET", p);
  /** multipart/form-data upload (knowledge files, media). */
  async function upload(path, file, field = "file") {
    const fd = new FormData(); fd.append(field, file);
    const res = await fetch(API_URL + path, { method: "POST", headers: { authorization: `Bearer ${store.token}`, "x-workspace-id": store.ws || "" }, credentials: "include", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Upload failed (${res.status})`);
    return data;
  }
  const post = (p, b = {}) => call("POST", p, b);
  const patch = (p, b) => call("PATCH", p, b);
  const put = (p, b) => call("PUT", p, b);
  const del = (p) => call("DELETE", p);

  // ---------- mapping API -> prototype shape ----------
  // Channel keys come from the backend's platform list (GET /channels/platforms): MESSENGER -> "messenger".
  const chKey = (type) => (type ? String(type).toLowerCase() : undefined);
  const STATUS = { UNPROCESSED: "Unprocessed", PENDING: "Pending", ON_HOLD: "On hold", CONFIRMED: "Confirmed", PACKING: "Packing", PICKUP_BOOKED: "Pickup booked", IN_TRANSIT: "In transit", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  const STATUS_BACK = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k]));
  const PAY = { COD: "Cash on delivery", BKASH: "bKash", NAGAD: "Nagad", CARD: "Card" };
  const STAGE = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", WON: "Won", LOST: "Lost" };
  const LABEL = { CUSTOMER: "Customer", LEAD: "Lead", ORDER: "Order" };
  const taka = (paisa) => Math.round(paisa) / 100;
  const hhmm = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  function dayName(d) {
    const x = new Date(d), t = new Date();
    const diff = Math.round((new Date(t.toDateString()) - new Date(x.toDateString())) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    if (diff < 7) return x.toLocaleDateString("en-GB", { weekday: "long" });
    return x.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  const shortTime = (d) => { const n = dayName(d); return n === "Today" ? hhmm(d) : n === "Yesterday" ? "Yesterday" : n.length > 6 ? n.slice(0, 3) : n; };
  const when = (d) => { const n = dayName(d); return n === "Today" ? `Today, ${hhmm(d)}` : n; };
  const initials = (n) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  /**
   * A sample customer line for "Simulate a customer", written from the shop's own data: the product the chat talks
   * about (or the first one in stock), in the language the customer wrote in last.
   */
  function simLine(conv, products) {
    const lastIn = [...conv.messages].reverse().find((m) => m.from === "customer");
    const lang = (lastIn && lastIn.lang) || (/[\u0980-\u09FF]/.test((lastIn && lastIn.text) || "") ? "bn" : "bn-Latn");
    const said = conv.messages.map((m) => (m.text || "").toLowerCase()).join(" ");
    const inStock = products.filter((p) => p.stock > 0);
    const p = inStock.find((x) => said.includes(x.name.toLowerCase().split(/[ ,]/)[0])) || inStock[0] || products[0];
    const name = p ? p.name.split(",")[0] : "";
    if (!name) return { lang, text: lang === "en" ? "Hi, are you open today?" : "Ache?" };
    const asks = conv.label === "ORDER"
      ? { bn: `আমার ${name} অর্ডারটা কবে পাব?`, "bn-Latn": `Amar ${name} order ta kobe pabo?`, en: `When will my ${name} order arrive?` }
      : { bn: `${name} এর দাম কত? ঢাকার বাইরে ডেলিভারি কত দিন লাগবে?`, "bn-Latn": `${name} ta ache? dam koto, delivery koto din?`, en: `Is the ${name} in stock? How long does delivery take?` };
    return { lang, text: asks[lang] || asks["bn-Latn"] };
  }

  function mapOrder(o, team) {
    return {
      id: String(o.number), _id: o.id, customer: o.customerName, channel: chKey(o.channel) || "web",
      items: o.items.map((i) => [i.name, i.quantity, taka(i.unitPricePaisa)]), delivery: taka(o.deliveryChargePaisa),
      payment: PAY[o.paymentMode] || o.paymentMode, status: STATUS[o.status] || o.status,
      courier: o.courierName || (o.courier ? o.courier[0].toUpperCase() + o.courier.slice(1) : "Not booked"), tracking: o.trackingCode || "",
      created: when(o.createdAt), by: o.createdBy === "AI" ? "AI" : team[o.createdById] || "Team", address: o.address,
      conversationId: o.conversationId, timeline: o.timeline,
      paymentStatus: o.paymentStatus, due: taka(o.duePaisa ?? 0), source: o.source || "ONLINE", phone: o.phone,
      via: o.via || "manual", links: o.links || [], profit: taka(o.profitPaisa ?? 0), margin: o.marginPct, costKnown: o.costKnown, contactId: o.contactId,
      courierFee: taka(o.courierFeePaisa ?? 0), discount: taka(o.discountPaisa ?? 0), statusKey: o.status, createdAt: o.createdAt,
      holdReason: o.holdReason, followUpAt: o.followUpAt, duplicateOfId: o.duplicateOfId, refundDue: taka(o.refundDuePaisa ?? 0), ad: o.ad,
    };
  }

  function mapMessages(items, team) {
    const out = [];
    let lastDay = null;
    for (const m of items) {
      if (m.draft) continue;
      const day = dayName(m.createdAt);
      if (day !== lastDay) { out.push({ day }); lastDay = day; }
      if (m.type === "ORDER_CARD" && m.order) { out.push({ order: String(m.order.number), linkReason: m.meta && m.meta.linkReason, time: hhmm(m.createdAt) }); continue; }
      const ad = m.meta && m.meta.referral && m.meta.referral.adTitle;
      const media = Array.isArray(m.media) ? m.media : [];
      const audio = m.type === "AUDIO" || media.some((a) => a && (a.type === "audio" || a.type === "voice" || String(a.mime || "").startsWith("audio/")));
      const voice = audio ? media.find((a) => a && (a.type === "audio" || a.type === "voice" || String(a.mime || "").startsWith("audio/"))) || {} : null;
      out.push({
        from: m.from, lang: m.lang || undefined, text: m.text || (audio ? "" : `[${m.type.toLowerCase()}]`), time: hhmm(m.createdAt),
        audio, seconds: voice ? voice.duration || null : null, transcript: (m.meta && m.meta.transcript) || null,
        latency: m.from === "ai" ? (m.latencyMs || 1000) / 1000 : undefined, by: m.authorId ? team[m.authorId] || "you" : undefined,
        ad: ad ? `Ad: ${ad}` : undefined, status: m.status, _id: m.id,
      });
    }
    return out;
  }

  // A team member with limited access gets "not allowed" from some lists. Those screens are hidden for them,
  // so an empty list stands in and the rest of the app still loads.
  const soft = (p, empty) => get(p).catch((err) => { if (err.status === 403) return empty; throw err; });
  async function load() {
    const [me, ws, members, convList, orders, comments, leads, dash, products, zones, knowledge, ai, channels, platforms] = await Promise.all([
      get("/auth/me"), get("/workspace"), soft("/workspace/members", { members: [], invites: [] }), soft("/conversations?limit=50", { items: [] }), soft("/orders?limit=100", { items: [] }),
      soft("/comments?limit=50", { posts: [] }), soft("/leads", { stages: [] }), soft("/dashboard?period=7d", null), soft("/products", []), soft("/delivery-zones", []),
      soft("/ai/knowledge", []), soft("/ai/settings", {}), soft("/channels", []), get("/channels/platforms"),
    ]);
    const tagDefs = await get("/tags").catch(() => []);
    const team = Object.fromEntries(members.members.map((m) => [m.userId, m.name]));
    const details = await Promise.all(convList.items.map(async (c) => [await get(`/conversations/${c.id}`), await get(`/conversations/${c.id}/messages?limit=50`)]));
    const transcriber = (details[0] && details[0][1].transcriber) || "demo";
    const allOrders = orders.items.map((o) => mapOrder(o, team));

    const conversations = details.map(([c, msgs]) => ({
      id: c.id, name: c.name, initials: c.initials, channel: chKey(c.channel), page: c.page, tag: LABEL[c.label], unread: c.unread,
      awaiting: c.awaiting, ai: c.ai, time: shortTime(c.lastMessageAt), window: c.window ? c.window.label : null,
      assigneeId: c.assigneeId, contactId: c.contact.id, label: c.label, tags: c.tags || [], channelId: c.channelId, channelType: c.channel,
      contact: {
        phone: c.contact.phone || "Not shared yet", source: c.contact.source || "", firstContact: when(c.contact.firstContactAt),
        messages: c.contact.messages, orders: c.contact.orders, ltv: taka(c.contact.lifetimePaisa), address: c.contact.address || "",
      },
      insight: c.contact.insight || "No insight yet. Press Generate.",
      messages: mapMessages(msgs.items, team),
    }));
    // Orders shown as cards in a chat must exist in D.orders even if older than the list page.
    const missing = new Set();
    conversations.forEach((c) => c.messages.forEach((m) => m.order && !allOrders.some((o) => o.id === m.order) && missing.add(m.order)));
    for (const n of missing) { const o = await get(`/orders/${n}`).catch(() => null); if (o) allOrders.push(mapOrder(o, team)); }

    const productList = products.map((p) => ({ name: p.name, stock: p.stock }));
    const simulated = { fallback: { lang: "bn-Latn", text: "Ache?" } };
    conversations.forEach((c) => { simulated[c.id] = simLine(c, productList); });

    const zoneSorted = zones.slice().sort((a, b) => a.chargePaisa - b.chargePaisa);
    return {
      workspace: { name: ws.name, place: ws.place || "", currency: ws.currency, country: ws.country },
      // What this person may open and change (owner: everything). app.js hides the rest of the menu.
      role: ws.role, access: ws.access || null, customAccess: !!ws.customAccess, transcriber,
      me: { name: me.name, initials: initials(me.name) },
      team: members.members.map((m) => m.name),
      teamMembers: members.members.map((m) => ({ id: m.userId, name: m.name })),
      credits: ws.credits,
      badges: ws.badges,
      needsReconnect: channels.filter((c) => c.status === "NEEDS_RECONNECT").map((c) => ({ id: c.id, type: c.type, name: c.name })),
      // Every platform the backend can connect: label, icon, colour, what it can do.
      platforms: platforms.platforms,
      platformsLive: platforms.live,
      notPossible: platforms.notPossible,
      channels: Object.fromEntries(platforms.platforms.map((p) => [chKey(p.type), { label: p.type === "MESSENGER" ? "Messenger" : p.label, icon: p.icon, color: p.color, short: p.short, type: p.type, account: p.account }])),
      channelList: channels.map((c) => ({ id: c.id, type: c.type, key: chKey(c.type), name: c.name, status: c.status })),
      tagDefs,
      products: products.map((p) => ({ sku: p.sku, name: p.name, price: taka(p.pricePaisa), stock: p.stock, _id: p.id })),
      delivery: { inside: zoneSorted[0] ? taka(zoneSorted[0].chargePaisa) : 0, outside: zoneSorted[1] ? taka(zoneSorted[1].chargePaisa) : 0 },
      conversations,
      orders: allOrders,
      posts: comments.posts.map((p) => ({
        id: p.id, channel: chKey(p.channel), title: p.title, initials: p.initials, time: when(p.postedAt),
        comments: p.comments.map((k) => ({ id: k.id, name: k.name, lang: k.lang || "en", text: k.text, category: k.category || "Other", reply: k.reply || "", state: { REPLIED: "replied", HIDDEN: "hidden", REVIEW: "review", NEW: "review" }[k.state] || "review", time: shortTime(k.createdAt) })),
      })),
      leads: leads.stages.flatMap((s) => s.items.map((l) => ({ _id: l.id, name: l.name, channel: chKey(l.channel) || "web", source: l.source || "", stage: STAGE[l.stage], owner: l.owner === "AI" ? "AI" : l.owner.split(" ")[0], note: l.note || "" }))),
      week: dash ? dash.series.map((d) => [d.weekday, d.ai, d.human, d.day]) : [],
      dashboard: dash,
      knowledge: knowledge.map((k) => ({ id: k.id, detail: k.detail || k.url || "", error: k.error || "", title: k.title, type: { CATALOG: "Live from Store", TEXT: "Text", FILE: "File", WEBSITE: "Website" }[k.type], status: { SYNCED: "Synced", INDEXED: "Indexed", INDEXING: "Indexing", PENDING: "Indexing", FAILED: "Failed" }[k.status], updated: k.updatedAt ? dayName(k.updatedAt) : "Live" })),
      aiSettings: ai,
      simulated,
    };
  }

  // ---------- sign in ----------
  function loginForm(err) {
    document.body.insertAdjacentHTML("beforeend", `
      <div id="dk-login" style="position:fixed;inset:0;display:grid;place-items:center;background:rgba(40,30,20,.35);z-index:100">
        <form style="background:var(--color-surface,#fff);padding:28px;border-radius:14px;width:min(360px,90vw);display:grid;gap:12px;box-shadow:0 10px 40px rgba(0,0,0,.2)">
          <h1 style="margin:0;font-size:1.3rem">Sign in to Dakghor</h1>
          ${err ? `<p style="color:#b3261e;margin:0">${err}</p>` : ""}
          <label>Email<input class="input" name="email" type="email" value="ayesha@example.com" required style="width:100%"></label>
          <label>Password<input class="input" name="password" type="password" value="password123" required style="width:100%"></label>
          <button class="btn" type="submit">Sign in</button>
          <p class="muted" style="margin:0;font-size:.85rem">Backend: ${BASE}</p>
        </form>
      </div>`);
    return new Promise((resolve) => {
      document.querySelector("#dk-login form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        try {
          const res = await fetch(API_URL + "/auth/login", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.get("email"), password: f.get("password") }) });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message);
          store.token = data.accessToken;
          store.ws = data.user.workspaces[0] && data.user.workspaces[0].id;
          document.getElementById("dk-login").remove();
          resolve();
        } catch (err) {
          document.getElementById("dk-login").remove();
          resolve(loginForm(err.message || "Could not reach the backend"));
        }
      });
    });
  }

  function paintShell(D) {
    const set = (sel, text) => { const el = document.querySelector(sel); if (el) el.textContent = text; };
    const nameEl = document.querySelector(".workspace__name");
    if (nameEl) nameEl.innerHTML = `${D.workspace.name}<span class="workspace__sub">${D.workspace.place}</span>`;
    set(".workspace__mark", initials(D.workspace.name));
    set(".credits__row .fig", `${D.credits.used.toLocaleString("en-IN")} of ${D.credits.limit.toLocaleString("en-IN")}`);
    const meter = document.querySelector(".credits .meter");
    if (meter) { meter.setAttribute("aria-valuenow", D.credits.used); meter.setAttribute("aria-valuemax", D.credits.limit); meter.querySelector("span").style.setProperty("--v", Math.min(1, D.credits.used / Math.max(1, D.credits.limit))); }
    set(".dot-count", D.badges.notifications);
    const bell = document.querySelector(".dot-count")?.closest("button");
    if (bell) bell.setAttribute("aria-label", `Notifications, ${D.badges.notifications} unread`);
    const av = document.querySelector(".topbar__end .avatar");
    if (av) { av.textContent = D.me.initials; av.setAttribute("aria-label", `Your account, ${D.me.name}`); }
  }

  // ---------- refresh and realtime ----------
  let refreshing = null;
  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      let fresh;
      try { fresh = await load(); }
      catch (err) {
        // Too many requests: wait as long as the server asks, then try once more. Other errors keep the old data.
        const secs = /retry in (\d+)/i.exec(err.message || "");
        if (!secs) { console.warn("Refresh failed:", err.message); return; }
        await new Promise((r) => setTimeout(r, (Number(secs[1]) + 1) * 1000));
        try { fresh = await load(); } catch (e2) { console.warn("Refresh failed:", e2.message); return; }
      }
      Object.keys(window.DATA).forEach((k) => delete window.DATA[k]);
      Object.assign(window.DATA, fresh);
      paintShell(window.DATA);
      const busyTyping = document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName) && document.activeElement.value;
      if (!busyTyping && window.__route) window.__route();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  let timer;
  const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 400); };

  function connectRealtime() {
    const s = document.createElement("script");
    s.src = BASE + "/socket.io/socket.io.js";
    s.onload = () => {
      const sock = window.io(BASE, { auth: { token: store.token, workspaceId: store.ws } });
      ["message.created", "message.updated", "conversation.updated", "comment.created", "comment.updated", "order.updated", "lead.updated", "notification.created"].forEach((ev) => sock.on(ev, soon));
      // Calls ring every agent's screen (modules.js draws the banner).
      sock.on("call.incoming", (c) => window.__onCall && window.__onCall("incoming", c));
      sock.on("call.updated", (c) => window.__onCall && window.__onCall("updated", c));
      sock.on("post.updated", (p) => window.__onLive && window.__onLive("post", p));
      sock.on("automation.ran", (r) => window.__onLive && window.__onLive("automation", r));
      sock.on("ai.replied", (p) => { window.__toast && window.__toast(`AI replied in ${(p.latencyMs / 1000).toFixed(1)} s.`); });
    };
    document.head.appendChild(s);
  }

  // ---------- actions used by app.js ----------
  const download = async (path, name) => {
    const res = await call("GET", path, undefined, true);
    const url = URL.createObjectURL(await res.blob());
    if (name) { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); } else window.open(url, "_blank");
  };
  window.API = {
    refresh,
    // Generic helpers for the newer screens (modules.js).
    get, post, patch, put, del,
    base: BASE,
    openHtml: (path) => download(path),
    /** Raw fetch Response, for endpoints that return HTML (website preview). */
    raw: (method, path, body) => call(method, path, body, true),
    send: (convId, text) => post(`/conversations/${convId}/messages`, { text, idempotencyKey: `${convId}-${Date.now()}` }),
    setAi: (convId, on) => patch(`/conversations/${convId}`, { aiActive: on }),
    assign: (convId, userId) => patch(`/conversations/${convId}`, { assigneeId: userId || null }),
    read: (convId) => post(`/conversations/${convId}/read`),
    simulate: (convId, text) => post(`/conversations/${convId}/simulate`, { text }),
    lead: (convId) => post(`/conversations/${convId}/lead`, {}),
    note: (contactId, text) => post(`/contacts/${contactId}/notes`, { text }),
    insight: (contactId) => post(`/contacts/${contactId}/insight`),
    comment: (id, action, text) => post(`/comments/${id}/${action}`, text ? { text } : {}),
    leadStage: (id, stage) => patch(`/leads/${id}`, { stage: stage.toUpperCase() }),
    bookCourier: (orderUuid) => post(`/orders/${orderUuid}/book-courier`, {}),
    setOrderStatus: (orderUuid, status) => patch(`/orders/${orderUuid}/status`, { status: STATUS_BACK[status] || status }),
    invoice: (orderUuid) => download(`/orders/${orderUuid}/invoice`),
    exportCsv: () => download("/reports/orders.csv", "orders.csv"),
    saveSettings: (s) => patch("/ai/settings", s),
    playground: (question, tone) => post("/ai/playground", { question, tone }),
    addKnowledgeText: (title, content) => post("/ai/knowledge", { type: "TEXT", title, content }),
    addKnowledgeLink: (title, url) => post("/ai/knowledge", { type: "WEBSITE", title, url }),
    uploadKnowledge: (file) => upload("/ai/knowledge/upload", file),
    deleteKnowledge: (id) => del(`/ai/knowledge/${id}`),
    upload,
    suggestions: (convId) => get(`/conversations/${convId}/suggestions`),
    dashboard: (period) => get(`/dashboard?period=${period}`),
    signOut: () => { post("/auth/logout").catch(() => {}); store.token = null; location.reload(); },
  };

  // ---------- boot ----------
  async function boot() {
    if (!store.token || !store.ws) await loginForm();
    let data;
    try {
      data = await load();
    } catch (err) {
      store.token = null;
      await loginForm(err.message);
      data = await load();
    }
    window.DATA = data;
    paintShell(data);
    // modules.js registers the newer screens before app.js draws the first page.
    for (const src of ["modules.js", "modules2.js", "modules3.js", "modules4.js"]) await new Promise((res) => { const m = document.createElement("script"); m.src = src; m.onload = m.onerror = res; document.body.appendChild(m); });
    const app = document.createElement("script");
    app.src = "app.js";
    document.body.appendChild(app);
    connectRealtime();
  }
  boot();
})();
