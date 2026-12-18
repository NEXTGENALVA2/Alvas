/* Dakghor: hash-routed screens drawn from window.DATA, which api.js loads from the backend. Actions call window.API. */
(() => {
  const D = window.DATA;
  const $ = (s, el = document) => el.querySelector(s);
  const main = $("#main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const taka = (n) => `<span class="tk">৳</span>${Number(n).toLocaleString("en-IN")}`;
  const icon = (id, s = 18) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const chInfo = (key) => D.channels[key] || { label: key ? key[0].toUpperCase() + key.slice(1).replace(/_/g, " ") : "Chat", icon: "ch-web" };
  const ch = (key, extra = "") => { const c = chInfo(key); return `<span class="ch">${icon(c.icon, 14)}${esc(c.label)}${extra ? `, ${esc(extra)}` : ""}</span>`; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? Math.min(ms, 60) : ms));
  const state = { details: null, drafts: {}, loaded: new Set(), hideReconnect: false, sugg: {}, period: "7d", dash: {} };
  const fail = (err) => toast(err && err.message ? err.message : "Something went wrong. Try again.");

  /* ---------- navigation ---------- */
  const NAV_ALL = [
    { label: "Conversations", items: [["messages", "Messages", "i-inbox"], ["comments", "Comments", "i-comment"], ["inquiries", "Inquiries", "i-mail"], ["calls", "Call center", "i-phone"]] },
    { label: "Sell", items: [["orders", "Orders", "i-box"], ["refunds", "Refunds and exchanges", "i-swap"], ["pos", "Point of sale", "i-register"], ["leads", "Leads", "i-lead"], ["carts", "Abandoned carts", "i-cart"], ["inventory", "Inventory", "i-stack"], ["outlets", "Outlets and stock", "i-pin"], ["reviews", "Reviews", "i-star"], ["website", "Website", "i-globe"]] },
    { label: "Grow", items: [["ads", "Ads manager", "i-megaphone"], ["posts", "Posts", "i-post"], ["automation", "Automation", "i-flow"]] },
    { label: "Understand", items: [["dashboard", "Dashboard", "i-grid"], ["reports", "Profit and loss", "i-chart"], ["accounts", "Monthly books", "i-book"]] },
    { label: "Workspace", items: [["channels", "Channels", "i-plug"], ["users", "Users and permissions", "i-shield"], ["team", "Team and payroll", "i-users"], ["checkout", "Checkout and blocking", "i-filter"], ["store", "Couriers and payments", "i-store"], ["data", "Import and export", "i-down"], ["settings", "AI and brand voice", "i-gear"]] }
  ];
  // Which access module each page belongs to (backend services/permissions.ts). Pages a member can't open are hidden.
  const MODULE_OF = { messages: "inbox", comments: "comments", inquiries: "inquiries", calls: "calls", orders: "orders", refunds: "orders", pos: "pos", leads: "customers", carts: "carts", inventory: "products", outlets: "products", reviews: "products", website: "website", ads: "ads", posts: "posts", automation: "automation", reports: "reports", accounts: "reports", channels: "channels", users: "users", team: "team", checkout: "settings", store: "settings", data: "data", settings: "settings" };
  const canOpen = (key) => { const a = D.access; const m = MODULE_OF[key]; return !a || !m || (a.modules[m] || "none") !== "none"; };
  const NAV = NAV_ALL.map((g) => ({ ...g, items: g.items.filter(([k]) => canOpen(k)) })).filter((g) => g.items.length);
  const homeKey = () => (canOpen("messages") ? "messages" : (NAV[0] && NAV[0].items[0] ? NAV[0].items[0][0] : "dashboard"));
  const unreadTotal = () => D.conversations.reduce((n, c) => n + c.unread, 0);
  const reviewTotal = () => D.posts.flatMap((p) => p.comments).filter((k) => k.state === "review").length;

  function drawNav(current) {
    $("#nav").innerHTML = NAV.map((g) => `
      <div class="nav__group"><div class="nav__label">${g.label}</div>
      ${g.items.map(([key, label, ic, later]) => {
        const badge = key === "messages" ? unreadTotal() : key === "comments" ? reviewTotal() : 0;
        return `<a class="nav__link" href="#/${key}" ${current === key ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span>${badge ? `<span class="count" aria-label="${badge} need attention">${badge}</span>` : later ? `<span class="later">later</span>` : ""}</a>`;
      }).join("")}
      </div>`).join("");
  }

  function parse() {
    const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
    const parts = path.split("/").filter(Boolean);
    return { mod: parts[0] || homeKey(), id: parts[1], q: new URLSearchParams(query || "") };
  }

  async function route() {
    const r = parse();
    drawNav(r.mod);
    closeNav();
    const screens = { messages: inbox, comments, orders, leads, dashboard, settings };
    // A newer screen in window.SCREENS replaces the built-in one (Comments lives in modules3.js).
    const fn = !canOpen(r.mod) ? noAccess : (window.SCREENS && window.SCREENS[r.mod]) || screens[r.mod] || later;
    if (!state.loaded.has(r.mod)) {
      main.innerHTML = skeletonPage(r.mod);
      state.loaded.add(r.mod);
      await wait(420);
      if (parse().mod !== r.mod) return;
    }
    fn(r);
    document.title = `${titleOf(r.mod)}, Dakghor prototype`;
  }
  const titleOf = (m) => NAV_ALL.flatMap((g) => g.items).find((i) => i[0] === m)?.[1] || "Messages";
  function noAccess() {
    main.innerHTML = `<div class="page"><div class="empty"><h2>You don't have access to this page</h2><p>The owner decides what each login can open. Ask them if you need it.</p><p><a class="btn btn--quiet btn--sm" href="#/${homeKey()}">Go to your start page</a></p></div></div>`;
  }

  function skeletonPage(mod) {
    if (mod === "messages") return `<div class="inbox"><div class="list"><div class="list__head"><div class="skeleton"><i style="width:40%"></i></div></div><div></div><div>${Array.from({ length: 7 }, () => `<div class="skel-row"><b></b><div class="skeleton"><i></i><i></i></div></div>`).join("")}</div></div><div class="thread"></div><aside class="details"><div class="skeleton"><i></i><i></i><i></i></div></aside></div><span class="visually-hidden" role="status">Loading conversations</span>`;
    return `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 6 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">Loading</span></div>`;
  }

  /* ---------- inbox ---------- */
  const FILTERS = [["all", "All"], ["unread", "Unread"], ["awaiting", "Awaiting"], ["orders", "Orders"]];
  const filterFn = { all: () => true, unread: (c) => c.unread > 0, awaiting: (c) => c.awaiting, orders: (c) => c.tag === "Order" };
  const lastText = (c) => { const m = [...c.messages].reverse().find((x) => (x.text || x.audio) && x.from !== "system"); return m ? (m.from === "ai" ? "AI: " : m.from === "human" ? "You: " : "") + (m.audio ? `🎤 ${m.transcript ? m.transcript.text : "Voice message"}` : m.text) : ""; };

  function inbox(r) {
    const f = r.q.get("f") || "all";
    const term = (r.q.get("s") || "").toLowerCase();
    const chF = r.q.get("ch") || "", lbF = r.q.get("lb") || "", tgF = r.q.get("tg") || "";
    const list = D.conversations.filter(filterFn[f] || filterFn.all).filter((c) => !term || (c.name + lastText(c)).toLowerCase().includes(term))
      .filter((c) => (!chF || c.channelId === chF) && (!lbF || c.label === lbF) && (!tgF || (c.tags || []).includes(tgF)));
    const chatChannels = (D.channelList || []).filter((x) => D.conversations.some((c) => c.channelId === x.id));
    const conv = D.conversations.find((c) => c.id === r.id) || (r.id ? null : list[0] || D.conversations[0]);
    const view = r.id ? (r.q.get("v") === "details" ? "details" : "thread") : "list";
    const detailsAttr = state.details === null ? "" : `data-details="${state.details ? "shown" : "hidden"}"`;
    if (conv && conv.unread) { conv.unread = 0; API.read(conv.id).catch(() => {}); }
    main.innerHTML = `
      <div class="inbox" data-view="${view}" ${detailsAttr}>
        <section class="list" aria-label="Conversations">
          <div class="list__head">
            <div class="list__title"><h1>Messages</h1><span class="list__count"><span class="fig">${unreadTotal()}</span> unread</span></div>
            <div class="list__filter">${icon("i-search", 16)}<label class="visually-hidden" for="conv-search">Search conversations</label><input id="conv-search" class="input" type="search" placeholder="Search by name or message" value="${esc(r.q.get("s") || "")}" autocomplete="off"></div>
            <div class="tabs" role="tablist" aria-label="Filter conversations">
              ${FILTERS.map(([k, l]) => `<a class="tab" role="tab" href="${hrefFor("messages", conv?.id, { f: k, s: r.q.get("s") })}" aria-selected="${f === k}">${l}${k === "unread" || k === "awaiting" ? `<span class="fig">${D.conversations.filter(filterFn[k]).length}</span>` : ""}</a>`).join("")}
            </div>
          </div>
          <div class="list__more" role="group" aria-label="More filters">
            <label class="visually-hidden" for="f-ch">Page or number</label><select id="f-ch" class="select select--sm" data-lf="ch"><option value="">All pages</option>${chatChannels.map((x) => `<option value="${x.id}" ${chF === x.id ? "selected" : ""}>${esc((D.channels[x.key] || {}).label || x.type)}: ${esc(x.name)}</option>`).join("")}</select>
            <label class="visually-hidden" for="f-lb">Stage</label><select id="f-lb" class="select select--sm" data-lf="lb"><option value="">Any stage</option>${[["CUSTOMER", "Customer"], ["LEAD", "Lead"], ["ORDER", "Order placed"]].map(([k, l]) => `<option value="${k}" ${lbF === k ? "selected" : ""}>${l}</option>`).join("")}</select>
            <label class="visually-hidden" for="f-tg">Tag</label><select id="f-tg" class="select select--sm" data-lf="tg"><option value="">Any tag</option>${(D.tagDefs || []).map((t) => `<option ${tgF === t.name ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
          </div>
          ${reconnectAlert()}
          ${list.length ? `<ul class="rows" role="list">${list.map((c) => rowHtml(c, conv, f, r.q.get("s"))).join("")}</ul>` : `<div class="empty"><h2>No conversations match</h2><p>Nothing in “${esc(FILTERS.find((x) => x[0] === f)[1])}” matches “${esc(term)}”. Clear the search to see every conversation.</p><a class="btn btn--quiet btn--sm" href="#/messages?f=${f}">Clear search</a></div>`}
        </section>
        ${conv ? threadHtml(conv) : `<section class="thread"><div></div><div class="empty"><h2>Pick a conversation</h2><p>Messages from every channel land in the list on the left.</p></div><div></div></section>`}
        ${conv ? detailsHtml(conv) : ""}
      </div>`;
    if (conv) { drawNav("messages"); bindThread(conv); }
    const s = $("#conv-search");
    s.addEventListener("input", debounce(() => { location.replace(hrefFor("messages", r.id, { f, s: s.value })); setTimeout(() => { const n = $("#conv-search"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 0); }, 250));
    main.querySelectorAll("[data-lf]").forEach((sel) => sel.addEventListener("change", () => { const p = new URLSearchParams(r.q); sel.value ? p.set(sel.dataset.lf, sel.value) : p.delete(sel.dataset.lf); location.hash = `#/messages${r.id ? "/" + r.id : ""}${p.toString() ? "?" + p : ""}`; }));
    $("[data-reconnect-hide]")?.addEventListener("click", () => { state.hideReconnect = true; $("[data-reconnect-hide]").closest(".alert").remove(); });
    const msgs = $(".messages"); if (msgs) msgs.scrollTop = msgs.scrollHeight;
  }

  const hrefFor = (mod, id, q = {}) => {
    // Keep the page, stage and tag filters while moving around the inbox.
    if (mod === "messages") { const cur = parse().q; ["ch", "lb", "tg"].forEach((k) => { if (cur.get(k) && q[k] === undefined) q = { ...q, [k]: cur.get(k) }; }); } const p = new URLSearchParams(); Object.entries(q).forEach(([k, v]) => v && v !== "all" && p.set(k, v)); const qs = p.toString(); return `#/${mod}${id ? "/" + id : ""}${qs ? "?" + qs : ""}`; };

  function rowHtml(c, cur, f, s) {
    return `<li><a class="row" href="${hrefFor("messages", c.id, { f, s })}" ${cur && cur.id === c.id ? 'aria-current="true"' : ""} data-unread="${c.unread > 0}">
      <span class="avatar" aria-hidden="true">${esc(c.initials)}</span>
      <span class="row__name">${esc(c.name)}</span><span class="row__time">${esc(c.time)}</span>
      <span class="row__text" lang="${lastLang(c)}">${esc(lastText(c))}</span>
      <span class="row__meta">${ch(c.channel)}<span class="chip">${esc(c.tag === "Order" ? "Order placed" : c.tag)}</span>${(() => { const tg = (c.tags || []).filter((t) => !(t === "Order placed" && c.label === "ORDER")); return tg.slice(0, 2).map((t) => window.DK ? window.DK.tagChip(t) : "").join("") + (tg.length > 2 ? `<span class="muted">+${tg.length - 2}</span>` : ""); })()}${c.awaiting ? `<span class="row__waiting">${icon("i-clock", 12)}Waiting for you</span>` : ""}${c.unread ? `<span class="count" aria-label="${c.unread} unread">${c.unread}</span>` : ""}</span>
    </a></li>`;
  }
  const lastLang = (c) => ([...c.messages].reverse().find((x) => x.text && x.from !== "system")?.lang || "en");

  function msgHtml(m, conv, isNew) {
    const nw = isNew ? " data-new" : "";
    if (m.day) return `<div class="daysep">${esc(m.day)}</div>`;
    if (m.order) return slipHtml(D.orders.find((o) => o.id === m.order), isNew, m.linkReason);
    if (m.from === "system") return `<div class="msg msg--system"${nw}>${icon("i-alert", 14)}<span>${esc(m.text)}</span></div>`;
    const lang = m.lang ? ` lang="${m.lang}"` : "";
    if (m.from === "customer" && m.audio) return `<div class="msg msg--in"${nw}>${m.ad ? `<span class="msg__ad">${icon("i-post", 12)}${esc(m.ad)}</span>` : ""}${window.DK && window.DK.voiceBubble ? window.DK.voiceBubble(m) : `<div class="bubble">${icon("i-mic", 14)} Voice message</div>`}<span class="msg__meta">${esc(m.time)}</span></div>`;
    if (m.from === "customer") return `<div class="msg msg--in"${nw}>${m.ad ? `<span class="msg__ad">${icon("i-post", 12)}${esc(m.ad)}</span>` : ""}<div class="bubble"${lang}>${esc(m.text)}</div><span class="msg__meta">${esc(m.time)}</span></div>`;
    const meta = m.from === "ai"
      ? `<span class="ai">Replied automatically in <span class="fig">${(m.latency || 1).toFixed(1)}&nbsp;s</span></span><span>at ${esc(m.time)}</span>${icon("i-checks", 14)}`
      : `<span>Sent by ${esc(m.by || "you")} at ${esc(m.time)}</span>${icon("i-checks", 14)}`;
    return `<div class="msg msg--out ${m.from === "human" ? "msg--human" : ""}"${nw}><div class="bubble"${lang}>${esc(m.text)}</div><span class="msg__meta">${meta}</span></div>`;
  }

  const LINK_WHY = { cancel: "wants to cancel", change: "wants to change or exchange", delivery: "asking about delivery", payment: "about payment", complaint: "complaint", other: "attached" };
  function slipHtml(o, isNew, linkReason) {
    if (!o) return "";
    const sub = o.items.reduce((n, [, q, p]) => n + q * p, 0);
    const attached = linkReason && linkReason !== "placed";
    return `<article class="slip ${attached ? "slip--linked" : ""}"${isNew ? " data-new" : ""} aria-label="Order ${o.id}">
      <div class="slip__top"><div><h3>Order <a class="fig" href="#/orders/${o.id}">${o.id}</a> ${attached ? `attached: ${esc(LINK_WHY[linkReason] || "attached")}` : "placed"}</h3><p>${attached ? `${esc(o.status)}, came from ${esc(((window.DK && window.DK.VIA[o.via]) || ["another channel"])[0].toLowerCase())}` : `${esc(o.payment)}, created by ${o.by === "AI" ? "the AI" : esc(o.by)}`}</p></div>${o.courier !== "Not booked" ? `<span class="pressed" aria-label="Status: booked">Booked</span>` : ""}</div>
      <table class="slip__lines"><tbody>
        ${o.items.map(([n, q, p]) => `<tr><td>${esc(n)}${q > 1 ? ` <span class="muted">x${q}</span>` : ""}</td><td class="fig">${taka(q * p)}</td></tr>`).join("")}
        <tr><td>Delivery</td><td class="fig">${taka(o.delivery)}</td></tr>
        <tr class="total"><td>Total to collect</td><td class="fig">${taka(sub + o.delivery)}</td></tr>
      </tbody></table>
      <div class="slip__courier">${icon("i-truck", 16)}<span>${o.courier === "Not booked" ? "Courier not booked yet" : `${esc(o.courier)} pickup booked, tracking <span class="fig">${esc(o.tracking)}</span>`}</span></div>
    </article>`;
  }

  function threadHtml(c) {
    const closed = c.window === "Closed";
    return `<section class="thread" aria-label="Conversation with ${esc(c.name)}">
      <header class="thread__head">
        <a class="icon-btn thread__back" href="#/messages" aria-label="Back to conversations">${icon("i-back", 20)}</a>
        <span class="avatar" aria-hidden="true">${esc(c.initials)}</span>
        <div class="thread__who"><h2>${esc(c.name)}</h2><div class="thread__sub">${ch(c.channel, c.page)}</div></div>
        <div class="thread__tools">
          <label class="switch" title="When on, the AI answers this conversation on its own"><input type="checkbox" id="ai-toggle" ${c.ai ? "checked" : ""}><span class="switch__track"></span><span>AI replies<span class="ai-state" id="ai-state">${c.ai ? "Answering on its own" : "Paused, you reply"}</span></span></label>
          <button class="btn btn--quiet btn--sm" type="button" data-call>${icon("i-phone", 16)}Call</button>
          <button class="icon-btn" type="button" aria-label="Show customer details" data-toggle-details>${icon("i-panel", 20)}</button>
        </div>
      </header>
      <div class="messages" id="messages" aria-live="polite">${c.messages.map((m) => msgHtml(m, c)).join("")}</div>
      <div class="composer">
        <div class="composer__row">
          <button class="chip" type="button" data-qa="order">${icon("i-plus", 12)}Order</button>
          <button class="chip" type="button" data-qa="attach">${icon("i-link", 12)}Attach order</button>
          <button class="chip" type="button" data-qa="lead">${icon("i-plus", 12)}Lead</button>
          <button class="chip" type="button" data-qa="tag">${icon("i-tag", 12)}Tags${(c.tags || []).length ? ` <span class="fig">${c.tags.length}</span>` : ""}</button>
          <button class="chip" type="button" data-qa="assign">Assign</button>
          <button class="chip sim-chip" type="button" data-simulate>Simulate a customer</button>
          <span class="spacer"></span>
          ${c.window ? `<span class="window ${closed ? "window--closed" : ""}">${icon("i-clock", 14)}${closed ? "Reply window closed, send a template" : `<span class="fig">${esc(c.window)}</span> left to reply`}</span>` : ""}
        </div>
        ${!c.ai ? `<div class="composer__row" id="suggestions" aria-live="polite"><span class="suggest-label">Suggested replies</span><span class="skeleton skeleton--inline" aria-hidden="true"><i></i></span><span class="visually-hidden">Asking the AI for a reply</span></div>` : ""}
        <form class="composer__box" id="composer">
          <label class="visually-hidden" for="draft">Reply to ${esc(c.name)}</label>
          <textarea id="draft" name="draft" rows="1" placeholder="${closed ? "Free replies are closed on WhatsApp after 24 hours" : c.ai ? "Write to take over from the AI, or let it answer" : "Write a reply"}" ${closed ? "disabled" : ""}>${esc(state.drafts[c.id] || "")}</textarea>
          <div class="composer__send">
            <button class="icon-btn" type="button" aria-label="Attach a file" ${closed ? "disabled" : ""}>${icon("i-clip", 20)}</button>
            <button class="btn" type="submit" ${closed ? "disabled" : ""}>${icon("i-send", 16)}Send</button>
          </div>
        </form>
        <span class="composer__note">${c.ai ? "Sending a reply pauses the AI for this conversation." : "The AI stays paused until you turn it back on."}</span>
      </div>
    </section>`;
  }

  /** Channels the platform signed out (token expired or revoked), from GET /channels. */
  function reconnectAlert() {
    const list = D.needsReconnect || [];
    if (!list.length || state.hideReconnect) return "";
    const one = list[0], name = (c) => `${chInfo(c.type.toLowerCase()).label} ${c.name}`;
    return `<div class="alert" role="alert">${icon("i-alert", 16)}<div><strong>${list.length === 1 ? `${esc(name(one))} needs reconnecting` : `${list.length} channels need reconnecting`}</strong><p>${list.length === 1 ? "The platform asked us to sign in again." : esc(list.map(name).join(", ")) + "."} New messages and posts there wait until you reconnect.</p></div><a class="btn btn--quiet btn--sm" href="#/channels">Reconnect</a><button class="icon-btn" type="button" data-reconnect-hide aria-label="Hide this until the next reload">${icon("i-x", 16)}</button></div>`;
  }

  /** Suggested replies come from the AI (GET /conversations/:id/suggestions), once per new customer message. */
  async function loadSuggestions(c) {
    const row = $("#suggestions"); if (!row) return;
    const n = c.messages.length;
    const draw = (items) => {
      const el = $("#suggestions"); if (!el || parse().id !== c.id) return;
      el.innerHTML = `<span class="suggest-label">Suggested replies</span>${items.length ? items.map((s) => `<button class="chip" type="button" data-suggest lang="${esc(s.lang || "")}">${esc(s.text)}</button>`).join("") : `<span class="muted">The AI has no suggestion for this chat right now.</span>`}`;
      el.querySelectorAll("[data-suggest]").forEach((b) => b.addEventListener("click", () => { const d = $("#draft"); d.value = b.textContent; state.drafts[c.id] = d.value; autosize(d); d.focus(); }));
    };
    const cached = state.sugg[c.id];
    if (cached && cached.n === n) { draw(cached.items); return; }
    try { const r = await API.suggestions(c.id); state.sugg[c.id] = { n, items: r.items || [] }; draw(state.sugg[c.id].items); }
    catch { draw([]); }
  }

  function detailsHtml(c) {
    const k = c.contact;
    return `<aside class="details" aria-label="Customer details">
      <section>
        <div class="who"><span class="avatar avatar--lg" aria-hidden="true">${esc(c.initials)}</span><div><h2>${esc(c.name)}</h2><p>${esc(k.address)}</p></div></div>
        <div class="composer__row">${ch(c.channel, c.page)}</div>
        ${window.DK ? window.DK.labelControl(c) : ""}
        <div class="composer__row tag-row">${(c.tags || []).map((t) => window.DK.tagChip(t)).join("")}<button class="btn btn--plain btn--sm" type="button" data-qa="tag">${icon("i-tag", 14)}${(c.tags || []).length ? "Edit tags" : "Add tags"}</button></div>
        <a class="btn btn--plain btn--sm thread__back" href="${hrefFor("messages", c.id)}">${icon("i-back", 16)}Back to the chat</a>
      </section>
      <section id="chat-orders" aria-label="Orders of this customer"></section>
      <section>
        <h2>Contact 360</h2>
        <dl class="facts">
          <dt>Phone</dt><dd class="fig">${esc(k.phone)}</dd>
          <dt>Source</dt><dd>${esc(k.source)}</dd>
          <dt>Messages</dt><dd class="fig">${k.messages}</dd>
          <dt>Orders</dt><dd class="fig">${k.orders}</dd>
          <dt>First contact</dt><dd>${esc(k.firstContact)}</dd>
          <dt>Lifetime value</dt><dd class="fig">${taka(k.ltv)}</dd>
        </dl>
      </section>
      <section>
        <div class="field"><label for="assignee">Assigned to</label>
          <select id="assignee" class="select"><option value="">${c.ai ? "AI, with a teammate as backup" : "Unassigned"}</option>${(D.teamMembers || []).map((t) => `<option value="${t.id}" ${t.id === c.assigneeId ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
        </div>
        <div class="field"><label for="note">Note for the team</label><textarea id="note" class="textarea" rows="2" placeholder="Only your team sees this"></textarea></div>
      </section>
      <section>
        <div class="section-head"><h2>AI insights</h2><button class="btn btn--quiet btn--sm" type="button" data-insight>Generate</button></div>
        <p class="insight" id="insight">${esc(c.insight)}</p>
      </section>
    </aside>`;
  }

  function bindThread(c) {
    const box = $("#messages");
    const draft = $("#draft");
    draft?.addEventListener("input", () => { state.drafts[c.id] = draft.value; autosize(draft); });
    draft?.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#composer").requestSubmit(); } });
    if (draft) autosize(draft);

    $("#composer")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = draft.value.trim();
      if (!text) { draft.focus(); return; }
      push(c, { from: "human", text, time: now(), by: "you" });
      draft.value = ""; state.drafts[c.id] = "";
      API.send(c.id, text).then((res) => {
        if (res.aiPaused) { setAi(c, false, true); toast("AI paused here while you handle this chat.", () => setAi(c, true)); }
        API.refresh();
      }).catch((err) => { fail(err); API.refresh(); });
    });

    $("#ai-toggle")?.addEventListener("change", (e) => { setAi(c, e.target.checked); toast(e.target.checked ? `AI is answering ${c.name} again.` : `AI paused for ${c.name}.`); });
    $("[data-toggle-details]")?.addEventListener("click", () => {
      if (matchMedia("(max-width: 60rem)").matches) { location.hash = hrefFor("messages", c.id, { v: "details" }); return; }
      const inboxEl = $(".inbox");
      const shown = getComputedStyle($(".details")).display !== "none";
      state.details = !shown; inboxEl.dataset.details = shown ? "hidden" : "shown";
    });
    $("[data-insight]")?.addEventListener("click", (e) => {
      const p = $("#insight"); p.innerHTML = `<span class="skeleton" aria-hidden="true"><i></i><i></i><i></i></span><span class="visually-hidden">Writing insights</span>`;
      const b = e.currentTarget; b.setAttribute("aria-busy", "true"); b.disabled = true;
      API.insight(c.contactId).then((r) => { c.insight = r.insight; p.textContent = r.insight; }).catch((err) => { p.textContent = c.insight; fail(err); }).finally(() => { b.removeAttribute("aria-busy"); b.disabled = false; });
    });
    $("#assignee")?.addEventListener("change", (e) => { const v = e.currentTarget.value; API.assign(c.id, v).then(() => { c.assigneeId = v || null; toast(v ? `Assigned to ${(D.teamMembers.find((t) => t.id === v) || {}).name}.` : "Unassigned."); }).catch(fail); });
    $("#note")?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey) return; e.preventDefault();
      const t = e.currentTarget, text = t.value.trim(); if (!text) return;
      API.note(c.contactId, text).then(() => { t.value = ""; toast("Note saved for the team."); }).catch(fail);
    });
    $("[data-call]")?.addEventListener("click", () => {
      if (!/\d{5,}/.test(c.contact.phone || "")) { toast(`${c.name} has not shared a phone number yet.`); return; }
      window.SCREENS && window.SCREENS.dial ? window.SCREENS.dial(c.contact.phone, c.contactId, c.name) : toast("Open the Call center to set up calling.");
    });
    document.querySelectorAll("[data-qa]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.qa;
      if (k === "order") window.DK.orderDialog({ conv: c });
      else if (k === "attach") window.DK.attachOrderDialog(c);
      else if (k === "tag") window.DK.tagPicker(c);
      else if (k === "lead") API.lead(c.id).then((r) => { toast(r.created ? `${c.name} added to Leads as New.` : `${c.name} is already in Leads.`); API.refresh(); }).catch(fail);
      else { const a = $("#assignee"); if (a) { if (getComputedStyle($(".details")).display === "none") $("[data-toggle-details]")?.click(); a.focus(); } }
    }));
    if (window.DK) { window.DK.chatOrdersSection(c, $("#chat-orders")); const det = $(".details"); if (det) window.DK.bindLabel(c, det); }
    if (!c.ai) loadSuggestions(c);
    $("[data-simulate]")?.addEventListener("click", simulate);
    box.scrollTop = box.scrollHeight;
  }

  function setAi(c, on, localOnly) {
    c.ai = on; if (on) c.awaiting = false;
    if (!localOnly) API.setAi(c.id, on).catch(fail);
    const t = $("#ai-toggle"); if (t) t.checked = on;
    const s = $("#ai-state"); if (s) s.textContent = on ? "Answering on its own" : "Paused, you reply";
  }

  function push(c, m) {
    c.messages.push(m); c.time = m.time || c.time;
    const box = $("#messages");
    if (box && parse().id === c.id || box && !parse().id) { box.insertAdjacentHTML("beforeend", msgHtml(m, c, true)); box.scrollTop = box.scrollHeight; }
    const row = document.querySelector(`.row[href*="/${c.id}"] .row__text`); if (row) row.textContent = lastText(c);
  }

  /** Pretend a customer wrote in, to watch the AI answer. The text is written from your own products and can be changed. */
  function simulate() {
    const r = parse();
    const open = D.conversations.filter((x) => x.window !== "Closed");
    const start = (r.mod === "messages" && open.find((x) => x.id === r.id)) || open[0];
    if (!start) { toast(D.conversations.length ? "Every chat's reply window is closed. Try again when a customer writes." : "No conversations yet. Connect a channel first."); return; }
    const textOf = (id) => (D.simulated[id] || D.simulated.fallback).text;
    const { el, close } = window.DK.modal("Simulate a customer message", `<form class="dk-form" id="sim-form">
      <div class="field"><label for="sim-conv">Chat</label><select id="sim-conv" class="select">${open.map((x) => `<option value="${x.id}" ${x.id === start.id ? "selected" : ""}>${esc(x.name)} · ${esc(chInfo(x.channel).label)}${x.page ? `, ${esc(x.page)}` : ""}</option>`).join("")}</select></div>
      <div class="field"><label for="sim-text">What the customer writes</label><textarea id="sim-text" class="textarea" rows="3" required>${esc(textOf(start.id))}</textarea><span class="field__help">Written from your products and the chat so far. Change it to test anything. Nothing is sent to a real customer.</span></div>
      <div class="page__actions"><button class="btn" type="submit">${icon("i-send", 16)}Send as the customer</button></div></form>`);
    const sel = el.querySelector("#sim-conv"), txt = el.querySelector("#sim-text");
    sel.addEventListener("change", () => { txt.value = textOf(sel.value); });
    el.querySelector("#sim-form").addEventListener("submit", (e) => { e.preventDefault(); const text = txt.value.trim(); if (!text) { txt.focus(); return; } close(); sendSimulated(sel.value, text); });
  }
  async function sendSimulated(id, text) {
    if (parse().mod !== "messages" || parse().id !== id) { location.hash = `#/messages/${id}`; await wait(700); }
    const c = D.conversations.find((x) => x.id === id); if (!c) return;
    push(c, { from: "customer", lang: (D.simulated[id] || {}).lang, text, time: now() });
    try { await API.simulate(c.id, text); } catch (err) { fail(err); return; }
    if (!c.ai) { toast(`${c.name} is waiting for you. AI is paused here.`); API.refresh(); return; }
    const box = $("#messages");
    box?.insertAdjacentHTML("beforeend", `<div class="typing" id="typing"><i></i><i></i><i></i>AI is writing</div>`); if (box) box.scrollTop = box.scrollHeight;
    // The real reply arrives over the socket; this refresh is a fallback if the socket is not connected.
    setTimeout(() => API.refresh(), 2500);
  }

  /* ---------- comments ---------- */
  function comments(r) {
    const f = r?.q.get("f") || "all";
    const keep = { all: () => true, review: (k) => k.state === "review", hidden: (k) => k.state === "hidden" }[f] || (() => true);
    const posts = D.posts.map((p) => ({ ...p, shown: p.comments.filter(keep) })).filter((p) => p.shown.length);
    const tabs = [["all", "All", 0], ["review", "Needs review", reviewTotal()], ["hidden", "Hidden", 0]];
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>Comments</h1><p>Every comment on your posts, answered or hidden by the AI. Borderline ones wait for you.</p></div>
        <div class="tabs" role="tablist" aria-label="Filter comments">${tabs.map(([k, l, n]) => `<a class="tab" role="tab" href="#/comments${k === "all" ? "" : "?f=" + k}" aria-selected="${f === k}">${l}${n ? ` <span class="fig">${n}</span>` : ""}</a>`).join("")}</div></div>
      <div class="posts">${posts.length ? posts.map((p) => `
        <section class="post" aria-label="${esc(p.title)}">
          <div class="post__card"><div class="post__thumb" aria-hidden="true">${esc(p.initials)}</div><h2>${esc(p.title)}</h2><p>${ch(p.channel)} posted ${esc(p.time)}</p></div>
          <ul class="clist">${p.shown.map(commentHtml).join("")}</ul>
        </section>`).join("") : `<div class="empty"><h2>${f === "review" ? "Nothing waits for review" : "No hidden comments"}</h2><p>${f === "review" ? "The AI answered or hid every comment it was sure about. Borderline ones will show up here." : "Spam and trolls the AI hides land here, so you can show one again if it was wrong."}</p><a class="btn btn--quiet btn--sm" href="#/comments">See all comments</a></div>`}</div></div>`;
    main.querySelectorAll("[data-c]").forEach((b) => b.addEventListener("click", onComment));
  }
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  function commentHtml(k) {
    const label = { replied: "", hidden: `<span class="chip chip--quiet">${icon("i-eye-off", 12)}Hidden by the AI</span>`, review: `<span class="chip chip--warn">Needs your review</span>` }[k.state];
    const actions = k.state === "hidden"
      ? `<button class="btn btn--plain btn--sm" type="button" data-c="unhide" data-id="${k.id}">Show again</button>`
      : `${k.state === "review" ? `<button class="btn btn--quiet btn--sm" type="button" data-c="ai" data-id="${k.id}">Let the AI reply</button>` : ""}<button class="btn btn--plain btn--sm" type="button" data-c="reply" data-id="${k.id}">Reply</button><button class="btn btn--plain btn--sm" type="button" data-c="hide" data-id="${k.id}">Hide</button><button class="btn btn--plain btn--sm" type="button" data-c="lead" data-id="${k.id}">Mark as lead</button>`;
    return `<li class="comment" data-state="${k.state}" id="k-${k.id}">
      <span class="avatar" aria-hidden="true">${esc(initials(k.name))}</span>
      <div class="comment__head"><strong>${esc(k.name)}</strong><span class="muted">${esc(k.time)}</span><span class="chip">${esc(k.category)}</span>${label}</div>
      <p class="comment__text" lang="${k.lang}">${esc(k.text)}</p>
      ${k.reply ? `<div class="comment__reply" lang="${k.lang}"><span>AI replied, and sent the details by message</span>${esc(k.reply)}</div>` : ""}
      <div class="comment__actions">${actions}</div>
    </li>`;
  }
  function onComment(e) {
    const b = e.currentTarget, k = D.posts.flatMap((p) => p.comments).find((x) => x.id === b.dataset.id);
    const redraw = () => { $(`#k-${k.id}`).outerHTML = commentHtml(k); $(`#k-${k.id}`).querySelectorAll("[data-c]").forEach((x) => x.addEventListener("click", onComment)); drawNav("comments"); };
    const act = b.dataset.c;
    const msg = { hide: "Comment hidden. Only the writer and their friends still see it.", unhide: "Comment shown again.", ai: "The AI replied.", lead: `${k.name} added to Leads.` };
    if (act === "reply") {
      const text = (window.prompt(`Reply to ${k.name}`) || "").trim(); if (!text) return;
      API.comment(k.id, "reply", text).then(() => { toast("Reply posted."); return API.refresh(); }).catch(fail);
      return;
    }
    b.disabled = true;
    API.comment(k.id, act).then(() => { toast(msg[act] || "Done."); return API.refresh(); }).catch((err) => { b.disabled = false; fail(err); });
  }

  /* ---------- orders ---------- */
  const STEP = { PENDING: "Pending", CONFIRMED: "Confirmed", PICKUP_BOOKED: "Pickup booked", IN_TRANSIT: "In transit", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  const PATH = ["CONFIRMED", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED"];
  const stamp = (d) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  /** What happened to the order (its timeline from the backend), then the steps still ahead. */
  function timelineHtml(o) {
    const ev = (o.timeline || []).slice().sort((a, b) => new Date(a.at) - new Date(b.at));
    const seen = new Set(ev.map((e) => e.status));
    const end = ["DELIVERED", "RETURNED", "CANCELLED"].includes(o.statusKey);
    const ahead = end ? [] : PATH.slice(PATH.indexOf(o.statusKey) + 1).filter((s) => !seen.has(s));
    const who = { AI: "by the AI", COURIER: "by the courier", SYSTEM: "", CUSTOMER: "by the customer" };
    return `<ol class="timeline">${ev.map((e) => { const bad = e.status === "RETURNED" || e.status === "CANCELLED"; const note = e.note && e.note.toLowerCase() !== (STEP[e.status] || "").toLowerCase() ? `: ${esc(e.note)}` : ""; return `<li data-done="true">${icon(bad ? "i-alert" : "i-check", 16)}<span>${esc(STEP[e.status] || e.status)}${note}${who[e.by] ? ` <span class="muted">${who[e.by]}</span>` : ""}</span><span class="muted">${esc(stamp(e.at))}</span></li>`; }).join("")}${ahead.map((s) => `<li data-done="false"><span class="tick"></span><span>${STEP[s]}</span><span></span></li>`).join("")}</ol>`;
  }
  function orders(r) {
    const sel = D.orders.find((o) => o.id === r.id) || D.orders[0];
    const f = r.q.get("f") || "all";
    const tabs = [["all", "All"], ["open", "Open"], ["delivered", "Delivered"], ["returned", "Returned"]];
    const pick = { all: () => true, open: (o) => ["Confirmed", "Pickup booked", "In transit"].includes(o.status), delivered: (o) => o.status === "Delivered", returned: (o) => o.status === "Returned" };
    const via = r.q.get("via") || "", lk = r.q.get("lk") || "";
    const VIA = (window.DK && window.DK.VIA) || {};
    const byVia = (o) => (!via || o.via === via) && (!lk || (lk === "yes" ? o.links.length > 0 : o.links.length === 0));
    const rows = D.orders.filter(pick[f]).filter(byVia);
    // Keep every filter in the links so picking a row does not drop them.
    const qs = (extra = {}) => { const p = new URLSearchParams(); const all = { f, via, lk, ...extra }; Object.entries(all).forEach(([k, v]) => { if (v && !(k === "f" && v === "all")) p.set(k, v); }); const t = p.toString(); return t ? "?" + t : ""; };
    const viaCount = (k) => D.orders.filter((o) => o.via === k).length;
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>Orders</h1><p>Every order, where it came from, and the chats it is tied to.</p></div>
        <div class="page__actions"><button class="btn btn--sm" type="button" data-new-order>${icon("i-plus", 16)}New order</button><button class="btn btn--quiet btn--sm" type="button" data-export>Export CSV</button></div></div>
      <div class="tabs" role="tablist" aria-label="Filter orders">${tabs.map(([k, l]) => `<a class="tab" role="tab" href="#/orders/${sel.id}${qs({ f: k })}" aria-selected="${f === k}">${l}<span class="fig">${D.orders.filter(pick[k]).filter(byVia).length}</span></a>`).join("")}</div>
      <div class="list__more orders__filters" role="group" aria-label="Where orders came from">
        <label class="visually-hidden" for="o-via">Came from</label><select id="o-via" class="select select--sm" data-of="via"><option value="">Came from: anywhere</option>${Object.entries(VIA).map(([k, [l]]) => `<option value="${k}" ${via === k ? "selected" : ""}>${l} (${viaCount(k)})</option>`).join("")}</select>
        <label class="visually-hidden" for="o-lk">Chat attached</label><select id="o-lk" class="select select--sm" data-of="lk"><option value="">With or without a chat</option><option value="yes" ${lk === "yes" ? "selected" : ""}>A chat is attached</option><option value="no" ${lk === "no" ? "selected" : ""}>No chat attached</option></select>
      </div>
      <div class="orders">
        <div class="table-wrap">${rows.length ? `<table class="table">
          <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Came from</th><th scope="col" class="hide-sm">Payment</th><th scope="col">Status</th><th scope="col" class="num">Total</th><th scope="col" class="num hide-sm">Profit</th><th scope="col" class="hide-sm">Created</th></tr></thead>
          <tbody>${rows.map((o) => { const t = o.items.reduce((n, [, q, p]) => n + q * p, 0) + o.delivery; return `<tr ${o.id === sel.id ? 'aria-selected="true"' : ""} data-href="#/orders/${o.id}${qs()}">
            <td><a class="fig" href="#/orders/${o.id}${qs()}">${o.id}</a></td>
            <td>${esc(o.customer)}<br>${ch(o.channel)}</td>
            <td>${window.DK ? window.DK.viaChip(o.via, o.links) : ""}</td>
            <td class="hide-sm">${esc(o.payment)}</td>
            <td>${o.status === "Delivered" ? `<span class="pressed pressed--sm">Delivered</span>` : `<span class="chip ${o.status === "Returned" ? "chip--warn" : ""}">${esc(o.status)}</span>`}</td>
            <td class="num fig">${taka(t)}</td>
            <td class="num fig hide-sm ${o.profit < 0 ? "is-loss" : ""}">${o.costKnown ? taka(o.profit) : `<span class="muted" title="Add a cost price to the product to see profit">–</span>`}</td>
            <td class="hide-sm muted">${esc(o.created)}</td></tr>`; }).join("")}</tbody></table>`
          : via || lk ? `<div class="empty"><h2>No orders match</h2><p>Nothing here with these filters. <a href="#/orders/${sel.id}${f === "all" ? "" : "?f=" + f}">Clear the filters</a>.</p></div>`
          : f === "returned" ? `<div class="empty"><h2>No returned orders</h2><p>Returns from your courier show up here with the reason the courier gave.</p></div>`
          : `<div class="empty"><h2>No orders here yet</h2><p>Orders from chats, comments, calls, the shop counter and your website land here.</p></div>`}</div>
        <aside class="desk-panel" aria-label="Order ${sel.id}">
          ${slipHtml(sel)}
          <dl class="order-facts">
            <div><dt>Came from</dt><dd><label class="visually-hidden" for="o-origin">Change where it came from</label><select id="o-origin" class="select select--sm">${Object.entries(VIA).map(([k, [l]]) => `<option value="${k}" ${sel.via === k ? "selected" : ""}>${l}</option>`).join("")}</select></dd></div>
            <div><dt>Profit</dt><dd class="fig ${sel.profit < 0 ? "is-loss" : ""}">${sel.costKnown ? `${taka(sel.profit)}${sel.margin != null ? ` <span class="muted">(${sel.margin}% margin)</span>` : ""}` : `<span class="muted">Add cost prices to the products to see it</span>`}</dd></div>
          </dl>
          <div id="order-chats"></div>
          ${timelineHtml(sel)}
          <p class="muted" style="font-size:var(--text-sm)">Deliver to ${esc(sel.address)}</p>
          <p class="pay-state" data-state="${esc(sel.paymentStatus)}">${sel.paymentStatus === "PAID" ? `${icon("i-check", 14)}Paid in full` : sel.paymentStatus === "PARTIAL" ? `Part paid, ${taka(sel.due)} still due` : sel.source === "POS" ? "Unpaid" : `${taka(sel.due)} to collect`}${sel.source !== "ONLINE" ? ` <span class="chip chip--quiet">${sel.source === "POS" ? "Shop counter" : "Website"}</span>` : ""}</p>
          <div class="page__actions">${sel.courier === "Not booked" && sel.source !== "POS" ? `<select class="select courier-pick" id="courier-pick" aria-label="Courier"><option value="">Default courier</option></select><button class="btn btn--sm" type="button" data-book>${icon("i-truck", 16)}Book courier pickup</button>` : `<button class="btn btn--quiet btn--sm" type="button" data-print>Print invoice</button>`}${(sel.conversationId || (sel.links[0] || {}).conversationId) ? `<a class="btn btn--plain btn--sm" href="#/messages/${sel.conversationId || sel.links[0].conversationId}">Open the chat</a>` : ""}</div>
          ${sel.due > 0 && !["Returned", "Cancelled"].includes(sel.status) ? `<div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-paylink>Send payment link</button><button class="btn btn--plain btn--sm" type="button" data-record>Record a payment</button></div>` : ""}
        </aside>
      </div></div>`;
    main.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (e.target.closest("a")) return; location.hash = tr.dataset.href; }));
    main.querySelectorAll("[data-of]").forEach((s2) => s2.addEventListener("change", () => { location.hash = `#/orders/${sel.id}${qs({ [s2.dataset.of]: s2.value })}`; }));
    $("[data-new-order]")?.addEventListener("click", () => window.DK.orderDialog({}));
    $("#o-origin")?.addEventListener("change", (e) => API.patch(`/orders/${sel._id}/origin`, { origin: e.target.value }).then(() => { toast(`Order ${sel.id} now shows as from ${VIA[e.target.value][0].toLowerCase()}.`); return API.refresh(); }).catch(fail));
    if (window.DK) window.DK.orderChatsSection(sel, $("#order-chats"));
    const courierPick = $("#courier-pick");
    if (courierPick) API.get("/couriers").then((list) => { courierPick.innerHTML = list.filter((c) => c.active).map((c) => `<option value="${esc(c.provider)}" ${c.isDefault ? "selected" : ""}>${esc(c.provider === "manual" ? (c.credentials.courierName || c.name) : c.name)}</option>`).join("") || `<option value="">No courier connected</option>`; }).catch(() => {});
    $("[data-book]")?.addEventListener("click", (e) => {
      const b = e.currentTarget, provider = courierPick && courierPick.value ? courierPick.value : undefined, body = { provider };
      if (provider === "manual") { const code = (prompt("Tracking number from the courier") || "").trim(); if (!code) return; body.trackingCode = code; }
      b.disabled = true;
      API.post(`/orders/${sel._id}/book-courier`, body).then(() => { toast(`Courier pickup booked for order ${sel.id}.`); return API.refresh(); }).catch((err) => { b.disabled = false; fail(err); });
    });
    $("[data-paylink]")?.addEventListener("click", async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await API.post(`/orders/${sel._id}/payment-link`, {});
        if (sel.conversationId) { await API.send(sel.conversationId, r.message); toast(`Payment link sent to ${sel.customer} in the chat.`); }
        else { await navigator.clipboard?.writeText(r.url).catch(() => {}); toast("Payment link copied. Paste it to the customer."); }
        if (!r.gateways.length) toast(`No gateway is set up for customers in ${r.country}. Connect one in Couriers and payments.`);
      } catch (err) { fail(err); } finally { b.disabled = false; }
    });
    $("[data-record]")?.addEventListener("click", () => {
      const amount = Number(prompt(`Amount received for order ${sel.id} (৳, due ${sel.due})`, sel.due)); if (!amount) return;
      const method = (prompt("How? cash, bkash, nagad, bank or card", "bkash") || "").trim().toLowerCase(); if (!method) return;
      const trx = (prompt("Transaction ID (optional)") || "").trim();
      API.post(`/orders/${sel._id}/payments`, { method: ["cash", "card", "bkash", "nagad", "rocket", "bank"].includes(method) ? method : "other", amount, transactionId: trx || undefined }).then(() => { toast("Payment recorded."); return API.refresh(); }).catch(fail);
    });
    $("[data-print]")?.addEventListener("click", () => API.invoice(sel._id).catch(fail));
    $("[data-export]")?.addEventListener("click", () => API.exportCsv().then(() => toast("orders.csv downloaded.")).catch(fail));
  }

  /* ---------- leads ---------- */
  const STAGES = ["New", "Contacted", "Qualified", "Won", "Lost"];
  function leads() {
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>Leads</h1><p>People who asked but have not bought yet. The AI adds them from chats and comments.</p></div></div>
      <div class="board">${STAGES.map((s) => { const L = D.leads.filter((l) => l.stage === s); return `<section class="col" aria-label="${s}"><div class="col__head"><span>${s}</span><span class="fig">${L.length}</span></div>
        ${L.length ? L.map((l) => `<article class="lead"><h3>${esc(l.name)}</h3><p>${esc(l.note)}</p><div class="lead__foot">${ch(l.channel)}<span>${l.owner === "AI" ? "AI" : esc(l.owner)}</span></div>
          <label class="visually-hidden" for="st-${esc(l.name)}">Stage for ${esc(l.name)}</label><select class="select" id="st-${esc(l.name)}" data-lead="${esc(l.name)}">${STAGES.map((x) => `<option ${x === s ? "selected" : ""}>${x}</option>`).join("")}</select></article>`).join("") : `<p class="col__empty">No leads here. Move a card in from another stage.</p>`}
      </section>`; }).join("")}</div></div>`;
    main.querySelectorAll("[data-lead]").forEach((sel) => sel.addEventListener("change", () => { const l = D.leads.find((x) => x.name === sel.dataset.lead); const prev = l.stage; l.stage = sel.value; leads(); API.leadStage(l._id, sel.value).then(() => toast(`${l.name} moved to ${l.stage}.`, () => { API.leadStage(l._id, prev).then(API.refresh).catch(fail); })).catch((err) => { l.stage = prev; leads(); fail(err); }); }));
  }

  /* ---------- dashboard ---------- */
  const PERIODS = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"]];
  const ORDER_STATUS = { PENDING: "Pending", CONFIRMED: "Confirmed", PICKUP_BOOKED: "Pickup booked", IN_TRANSIT: "In transit", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  /** A round step for the chart's grid lines: 1, 2, 5, 10, 20, 50... */
  const niceStep = (v) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1)))); return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= v) || 10 * p; };
  async function dashboard() {
    const per = state.period;
    // 7 days comes with the page load (and every refresh); the other periods are fetched and kept for a minute.
    let d = per === "7d" ? D.dashboard : state.dash[per] && Date.now() - state.dash[per].t < 60_000 ? state.dash[per].d : null;
    if (!d) {
      try { d = await API.dashboard(per); state.dash[per] = { d, t: Date.now() }; } catch (err) { fail(err); return; }
      if (parse().mod !== "dashboard" || state.period !== per) return;
    }
    const ai = d.aiReplies, hu = d.humanReplies;
    const series = d.series || [];
    const W = 560, H = 220, gap = (W - 40) / Math.max(series.length, 1), bw = Math.max(4, Math.min(22, gap * 0.6));
    const top = Math.max(4, ...series.map((x) => x.ai + x.human));
    const step = niceStep(top / 3), max = Math.ceil(top / step) * step;
    const y = (v) => H - 24 - (v / max) * (H - 40);
    const label = (x, i) => per === "today" ? "Today" : per === "7d" ? x.weekday : i % 5 === 0 || i === series.length - 1 ? String(Number(x.day.slice(8))) : "";
    const bars = series.map((x, i) => { const bx = 40 + i * gap + (gap - bw) / 2; const yA = y(x.ai), yT = y(x.ai + x.human); return `<g><title>${esc(x.day)}: ${x.ai} by the AI, ${x.human} by your team</title><rect class="bar-ai" x="${bx}" y="${yA}" width="${bw}" height="${Math.max(0, H - 24 - yA)}" rx="1"/><rect class="bar-human" x="${bx}" y="${yT}" width="${bw}" height="${Math.max(0, yA - yT - (x.human ? 2 : 0))}" rx="2"/></g><text x="${bx + bw / 2}" y="${H - 6}" text-anchor="middle">${label(x, i)}</text>`; }).join("");
    const grid = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map((v) => `<line x1="40" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="30" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
    const fmtDay = (x) => new Date(x.day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
    const span = series.length > 1 ? `${fmtDay(series[0])} to ${fmtDay(series[series.length - 1])}` : series[0] ? fmtDay(series[0]) : "";
    const title = { today: "Today", "7d": "This week", "30d": "The last 30 days" }[per];
    const sub = { today: "Since midnight", "7d": "The last seven days", "30d": "The last thirty days" }[per];
    const latest = (d.latestOrders || []).map((o) => ({ id: String(o.number), customer: o.customerName, status: ORDER_STATUS[o.status] || o.status, total: o.totalPaisa / 100, via: o.via }));
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>${title} at ${esc(D.workspace.name)}</h1><p>${sub}, live from your workspace.</p></div>
        <fieldset class="groove"><legend>Period</legend>${PERIODS.map(([k, l]) => `<input type="radio" name="per" id="per-${k}" value="${k}" ${per === k ? "checked" : ""}><label for="per-${k}">${l}</label>`).join("")}</fieldset></div>
      <div class="dash">
        <div>
          <div class="hero-fig"><span class="hero-fig__value fig-display">${d.aiShare}<small>%</small></span><p>of replies to customers were written by the AI with no one stepping in.</p><p class="note">${ai + hu ? `${ai.toLocaleString("en-IN")} of ${(ai + hu).toLocaleString("en-IN")} replies` : "No replies yet in this period"}${d.customerMessages ? `, for ${d.customerMessages.toLocaleString("en-IN")} customer messages` : ""}.</p></div>
          <dl class="stats">
            <div class="stat"><dt>Median AI reply</dt><dd>${d.medianAiReplySeconds != null ? d.medianAiReplySeconds + "&nbsp;s" : "–"}</dd></div>
            <div class="stat"><dt>Orders from chat</dt><dd>${d.ordersFromChat}</dd></div>
            <div class="stat"><dt>Order value</dt><dd>${taka(Math.round(d.orderValuePaisa / 100))}</dd></div>
          </dl>
        </div>
        <div class="chart">
          <h2>Replies per day</h2>
          <div class="legend"><span><i class="sw-ai"></i>Answered by the AI</span><span><i class="sw-human"></i>Answered by your team</span></div>
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Replies per day by the AI and your team, ${esc(span)}"><g class="grid">${grid}</g>${bars}</svg>
        </div>
      </div>
      <div>
        <h2 style="font-size:var(--text-lg);margin-bottom:var(--space-sm)">Latest orders</h2>
        ${latest.length ? `<table class="table"><thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Came from</th><th scope="col">Status</th><th scope="col" class="num">Total</th></tr></thead>
        <tbody>${latest.map((o) => `<tr data-href="#/orders/${o.id}"><td><a class="fig" href="#/orders/${o.id}">${o.id}</a></td><td>${esc(o.customer)}</td><td>${window.DK ? window.DK.viaChip(o.via) : ""}</td><td><span class="chip">${esc(o.status)}</span></td><td class="num fig">${taka(o.total)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">No orders yet.</p>`}
      </div></div>`;
    main.querySelectorAll('input[name="per"]').forEach((r) => r.addEventListener("change", () => { state.period = r.value; dashboard(); }));
    main.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
  }

  /* ---------- AI settings ---------- */
  /** The product the previews talk about: the first one in stock. */
  const sampleProduct = () => D.products.find((p) => p.stock > 0) || D.products[0];
  const bnTaka = (n) => `৳${Number(n).toLocaleString("bn-BD")}`;
  /** How each tone would answer a price question, written from your first product and delivery charge. */
  function tonePreview(tone) {
    const p = sampleProduct();
    if (!p) return "Add a product in Inventory to see how the AI would quote it.";
    const name = p.name.split(",")[0], price = bnTaka(p.price), del = D.delivery.inside ? bnTaka(D.delivery.inside) : "";
    const sign = D.aiSettings && D.aiSettings.signOff ? ` ${D.aiSettings.signOff}` : "";
    const stock = p.stock <= 5 ? ` স্টকে মাত্র ${p.stock.toLocaleString("bn-BD")}টা আছে।` : "";
    return {
      friendly: `আসসালামু আলাইকুম! ${name} এর দাম মাত্র ${price}।${del ? ` ঢাকায় ডেলিভারি ${del},` : ""} ক্যাশ অন ডেলিভারি আছে।${stock} নিবেন?${sign}`,
      plain: `${name} এর দাম ${price}।${del ? ` ঢাকায় ডেলিভারি চার্জ ${del}।` : ""}${stock}${sign}`,
      formal: `আসসালামু আলাইকুম। ${name} এর মূল্য ${price}।${del ? ` ঢাকার ভিতরে ডেলিভারি চার্জ ${del}।` : ""}${stock} ধন্যবাদ।${sign}`,
    }[tone];
  }
  function settings() {
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>AI and brand voice</h1><p>How the AI talks to your customers, what it knows, and when it hands over to your team.</p></div>
        <div class="page__actions"><button class="btn btn--sm" type="button" data-save>Save changes</button></div></div>
      <div class="settings">
        <form class="settings__col" onsubmit="return false">
          <h2>Voice</h2>
          <div class="field"><span class="field__label" id="tone-l">Tone</span>
            <fieldset class="groove" aria-labelledby="tone-l"><legend>Tone</legend>
              <input type="radio" name="tone" id="t-friendly" value="friendly"><label for="t-friendly">Friendly</label>
              <input type="radio" name="tone" id="t-plain" value="plain" checked><label for="t-plain">Plain</label>
              <input type="radio" name="tone" id="t-formal" value="formal"><label for="t-formal">Formal</label>
            </fieldset><span class="field__help">The preview on the right rewrites as you switch.</span></div>
          <div class="field"><span class="field__label">Reply in</span><div class="checks">
            <label class="check"><input type="checkbox" data-lang="bn" checked>Bangla</label><label class="check"><input type="checkbox" data-lang="en" checked>English</label><label class="check"><input type="checkbox" data-lang="bn-Latn" checked>Banglish</label></div>
            <span class="field__help">The AI answers in the language the customer wrote in.</span></div>
          <div class="field"><label for="sign">Sign off with</label><input id="sign" class="input" name="sign" autocomplete="off" value="${esc((D.aiSettings && D.aiSettings.signOff) || "")}"><span class="field__help"></span></div>
          <h2>Hand over to your team when</h2>
          <ul class="rules">
            <li><span>A customer complains or is angry</span><label class="switch"><input type="checkbox" data-k="handoffOnComplaint" checked aria-label="Hand over on complaints"><span class="switch__track"></span></label></li>
            <li><span>Someone asks for a discount or bulk price</span><label class="switch"><input type="checkbox" data-k="handoffOnDiscount" checked aria-label="Hand over on discounts"><span class="switch__track"></span></label></li>
            <li><span>A refund or payment dispute comes up</span><label class="switch"><input type="checkbox" data-k="handoffOnRefund" checked aria-label="Hand over on refunds"><span class="switch__track"></span></label></li>
            <li><span>The AI is not sure of the answer</span><label class="switch"><input type="checkbox" data-k="handoffWhenUnsure" checked aria-label="Hand over when unsure"><span class="switch__track"></span></label></li>
          </ul>
          <h2>What the AI knows</h2>
          <table class="table"><thead><tr><th scope="col">Source</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead>
          <tbody>${D.knowledge.map((k) => `<tr><td>${esc(k.title)}${k.detail ? `<br><span class="muted" style="font-size:var(--text-sm)">${esc(k.detail)}</span>` : ""}${k.error ? `<br><span class="danger" style="font-size:var(--text-sm)">${esc(k.error)}</span>` : ""}</td><td class="muted">${esc(k.type)}</td><td>${k.status === "Indexing" ? `<span class="chip">Reading now</span>` : `<span class="chip chip--quiet">${esc(k.status)}</span>`}</td><td>${k.id && k.id !== "catalog" ? `<button class="icon-btn" type="button" data-kdel="${esc(k.id)}" aria-label="Remove ${esc(k.title)}">${icon("i-trash", 16)}</button>` : ""}</td></tr>`).join("")}</tbody></table>
          <div><button class="btn btn--quiet btn--sm" type="button" data-upload>${icon("i-plus", 14)}Add text, a link or a file</button></div>
        </form>
        <div class="settings__col">
          <h2>Try it before customers do</h2>
          <p class="lead-in">Ask what a customer would ask. Nothing here is sent to anyone.</p>
          <div class="playground">
            <div class="messages" id="pg">
              ${sampleProduct() ? `<div class="msg msg--in"><div class="bubble" lang="bn">${esc(sampleProduct().name.split(",")[0])} এর দাম কত?</div></div>` : ""}
              <div class="msg msg--out"><div class="bubble" lang="bn" id="pg-answer">${esc(tonePreview("plain"))}</div><span class="msg__meta"><span class="ai">Preview, plain tone</span></span></div>
            </div>
            <form id="pg-form"><label class="visually-hidden" for="pg-q">Ask the AI a test question</label><input id="pg-q" class="input" placeholder="${esc(sampleProduct() ? `Try: ${sampleProduct().name.split(",")[0]} er warranty koto din?` : "Try: delivery koto din lagbe?")}" autocomplete="off"><button class="btn btn--quiet btn--sm" type="submit">Ask</button></form>
          </div>
        </div>
      </div></div>`;
    main.querySelectorAll('input[name="tone"]').forEach((r) => r.addEventListener("change", () => {
      $("#pg-answer").textContent = tonePreview(r.value);
      $("#pg-answer").nextElementSibling?.remove();
      $("#pg-answer").insertAdjacentHTML("afterend", `<span class="msg__meta"><span class="ai">Preview, ${r.value} tone</span></span>`);
    }));
    const S = D.aiSettings || {};
    if (S.tone) { const r = $(`#t-${S.tone.toLowerCase()}`); if (r) { r.checked = true; $("#pg-answer").textContent = tonePreview(r.value); } }
    if (S.languages) main.querySelectorAll("[data-lang]").forEach((c) => (c.checked = S.languages.includes(c.dataset.lang)));
    main.querySelectorAll("[data-k]").forEach((c) => { if (typeof S[c.dataset.k] === "boolean") c.checked = S[c.dataset.k]; });
    const tone = () => ($('input[name="tone"]:checked') || {}).value || "plain";
    $("#pg-form").addEventListener("submit", async (e) => {
      e.preventDefault(); const q = $("#pg-q"); const text = q.value.trim(); if (!text) { q.focus(); return; }
      const pg = $("#pg"); pg.insertAdjacentHTML("beforeend", `<div class="msg msg--in" data-new><div class="bubble">${esc(text)}</div></div><div class="typing" id="pg-typing"><i></i><i></i><i></i>AI is writing</div>`); q.value = "";
      try {
        const r = await API.playground(text, tone().toUpperCase());
        $("#pg-typing")?.remove();
        const from = r.handoff ? `Would hand over to your team${r.handoffReason ? ": " + esc(r.handoffReason) : ""}` : `Answered in <span class="fig">${(r.latencyMs / 1000).toFixed(1)}&nbsp;s</span>`;
        pg.insertAdjacentHTML("beforeend", `<div class="msg msg--out" data-new><div class="bubble" lang="${esc(r.language || "bn")}">${esc(r.reply)}</div><span class="msg__meta"><span class="ai">${from}</span></span></div>`);
      } catch (err) { $("#pg-typing")?.remove(); fail(err); }
    });
    $("[data-save]").addEventListener("click", (e) => {
      const b = e.currentTarget; b.disabled = true;
      const body = { tone: tone().toUpperCase(), languages: [...main.querySelectorAll("[data-lang]:checked")].map((c) => c.dataset.lang), signOff: $("#sign").value.trim() || null };
      main.querySelectorAll("[data-k]").forEach((c) => (body[c.dataset.k] = c.checked));
      if (!body.languages.length) { b.disabled = false; toast("Pick at least one reply language."); return; }
      API.saveSettings(body).then((s) => { D.aiSettings = { ...S, ...s }; b.textContent = "Saved"; setTimeout(() => { b.textContent = "Save changes"; b.disabled = false; }, 2000); }).catch((err) => { b.disabled = false; fail(err); });
    });
    $("[data-upload]").addEventListener("click", knowledgeDialog);
    main.querySelectorAll("[data-kdel]").forEach((b) => b.addEventListener("click", () => {
      const k = D.knowledge.find((x) => x.id === b.dataset.kdel);
      if (!confirm(`Remove ${k ? k.title : "this source"}? The AI stops using it.`)) return;
      API.deleteKnowledge(b.dataset.kdel).then(() => { toast("Removed."); return API.refresh(); }).catch(fail);
    }));
  }

  /** Teach the AI: paste text, give a web page, or upload a .txt, .md, .csv or .json file. */
  function knowledgeDialog() {
    const { el, close } = window.DK.modal("Add what the AI should know", `<form class="dk-form" id="kn-form">
      <fieldset class="groove"><legend>Kind</legend><input type="radio" name="kn" id="kn-text" value="text" checked><label for="kn-text">Text</label><input type="radio" name="kn" id="kn-link" value="link"><label for="kn-link">Web page</label><input type="radio" name="kn" id="kn-file" value="file"><label for="kn-file">File</label></fieldset>
      <div class="field" data-kn="text link"><label for="kn-title">Name</label><input id="kn-title" class="input" placeholder="For example: Return policy"></div>
      <div class="field" data-kn="text"><label for="kn-body">Text</label><textarea id="kn-body" class="textarea" rows="6" placeholder="Paste your return policy, warranty terms, size chart, shop hours..."></textarea></div>
      <div class="field" data-kn="link" hidden><label for="kn-url">Page address</label><input id="kn-url" class="input" type="url" placeholder="https://yourshop.com/return-policy"><span class="field__help">The AI reads the page now and again when you press Re-read.</span></div>
      <div class="field" data-kn="file" hidden><label for="kn-up">File</label><input id="kn-up" class="input" type="file" accept=".txt,.md,.csv,.json"><span class="field__help">.txt, .md, .csv or .json. For a PDF, copy its text into Text.</span></div>
      <div class="page__actions"><button class="btn" type="submit">Add</button></div></form>`);
    const kind = () => el.querySelector('input[name="kn"]:checked').value;
    el.querySelectorAll('input[name="kn"]').forEach((r) => r.addEventListener("change", () => el.querySelectorAll("[data-kn]").forEach((f) => { f.hidden = !f.dataset.kn.split(" ").includes(kind()); })));
    el.querySelector("#kn-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = e.submitter || el.querySelector('button[type="submit"]');
      const title = el.querySelector("#kn-title").value.trim(), k = kind();
      try {
        b.disabled = true;
        if (k === "file") { const f = el.querySelector("#kn-up").files[0]; if (!f) { toast("Pick a file."); return; } await API.uploadKnowledge(f); }
        else if (!title) { toast("Give it a name."); el.querySelector("#kn-title").focus(); return; }
        else if (k === "link") { const url = el.querySelector("#kn-url").value.trim(); if (!url) { toast("Paste the page address."); return; } await API.addKnowledgeLink(title, url); }
        else { const body = el.querySelector("#kn-body").value.trim(); if (!body) { toast("Paste the text."); return; } await API.addKnowledgeText(title, body); }
        close(); toast("Added. The AI is reading it."); API.refresh();
      } catch (err) { fail(err); } finally { b.disabled = false; }
    });
  }

  /** An address no screen answers to. */
  function later(r) {
    main.innerHTML = `<div class="later-page"><div class="empty"><h1>There is no “${esc(r.mod)}” page</h1><p>The link may be old. Pick a page on the left, or go back to the inbox.</p><a class="btn btn--quiet btn--sm" href="#/messages">Back to the inbox</a></div></div>`;
  }

  /* ---------- shared bits ---------- */
  function addLead(l) {
    if (D.leads.some((x) => x.name === l.name)) { toast(`${l.name} is already in Leads.`); return; }
    const lead = { owner: "AI", stage: "New", ...l };
    D.leads.unshift(lead);
    toast(`${l.name} added to Leads as New.`, () => { D.leads.splice(D.leads.indexOf(lead), 1); if (parse().mod === "leads") leads(); });
  }
  function toast(text, undo) {
    const t = document.createElement("div"); t.className = "toast";
    t.innerHTML = `<span>${esc(text)}</span>${undo ? `<button class="btn btn--sm" type="button">Undo</button>` : ""}`;
    $("#toasts").append(t);
    const kill = () => { t.dataset.leaving = ""; setTimeout(() => t.remove(), 240); };
    if (undo) t.querySelector("button").addEventListener("click", () => { undo(); kill(); });
    setTimeout(kill, undo ? 7000 : 4000);
  }
  function busy(btn, ms, done) { btn.setAttribute("aria-busy", "true"); btn.disabled = true; setTimeout(() => { btn.removeAttribute("aria-busy"); btn.disabled = false; done(); }, reduce ? 200 : ms); }
  function autosize(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; }
  function debounce(fn, ms) { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; }
  const now = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  /* sidebar on small screens */
  const shell = $(".shell"), scrim = $("#scrim");
  function closeNav() { shell.dataset.nav = "closed"; scrim.hidden = true; $("#menu-btn").setAttribute("aria-expanded", "false"); }
  $("#menu-btn").addEventListener("click", () => { shell.dataset.nav = "open"; scrim.hidden = false; $("#menu-btn").setAttribute("aria-expanded", "true"); $("#nav a")?.focus(); });
  scrim.addEventListener("click", closeNav);

  /* create menu */
  const cb = $("#create-btn"), cm = $("#create-menu");
  cb.addEventListener("click", () => { const open = cm.hidden; cm.hidden = !open; cb.setAttribute("aria-expanded", String(open)); if (open) cm.querySelector("button").focus(); });
  cm.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) { location.hash = b.dataset.go; cm.hidden = true; cb.setAttribute("aria-expanded", "false"); } });
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) { cm.hidden = true; cb.setAttribute("aria-expanded", "false"); } });

  /* command palette */
  const pal = $("#palette"), pin = $("#palette-input"), plist = $("#palette-list");
  const items = () => [
    ...NAV.flatMap((g) => g.items).map(([k, l]) => ({ label: l, hint: "Page", href: `#/${k}` })),
    ...D.conversations.map((c) => ({ label: c.name, hint: chInfo(c.channel).label, href: `#/messages/${c.id}` })),
    ...D.orders.map((o) => ({ label: `Order ${o.id}, ${o.customer}`, hint: o.status, href: `#/orders/${o.id}` }))
  ];
  let pIdx = 0, pRes = [];
  function drawPalette() {
    const q = pin.value.toLowerCase(); pRes = items().filter((i) => i.label.toLowerCase().includes(q)).slice(0, 9); pIdx = Math.min(pIdx, Math.max(pRes.length - 1, 0));
    plist.innerHTML = pRes.length ? pRes.map((i, n) => `<li><button type="button" role="option" aria-selected="${n === pIdx}" data-href="${i.href}">${esc(i.label)}<span>${esc(i.hint)}</span></button></li>`).join("") : `<li class="empty"><p>Nothing matches “${esc(pin.value)}”. Try a customer name or an order number.</p></li>`;
  }
  let lastFocus;
  function openPalette() { lastFocus = document.activeElement; pal.hidden = false; pin.value = ""; pIdx = 0; drawPalette(); pin.focus(); }
  function closePalette() { pal.hidden = true; lastFocus?.focus?.(); }
  $("#search-btn").addEventListener("click", openPalette);
  pin.addEventListener("input", () => { pIdx = 0; drawPalette(); });
  pin.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); pIdx = Math.min(pIdx + 1, pRes.length - 1); drawPalette(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); pIdx = Math.max(pIdx - 1, 0); drawPalette(); }
    else if (e.key === "Enter" && pRes[pIdx]) { location.hash = pRes[pIdx].href; closePalette(); }
  });
  plist.addEventListener("click", (e) => { const b = e.target.closest("[data-href]"); if (b) { location.hash = b.dataset.href; closePalette(); } });
  pal.addEventListener("click", (e) => { if (e.target === pal) closePalette(); });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); pal.hidden ? openPalette() : closePalette(); }
    else if (e.key === "Escape") { if (!pal.hidden) closePalette(); else if (!cm.hidden) { cm.hidden = true; cb.focus(); } else if (shell.dataset.nav === "open") { closeNav(); $("#menu-btn").focus(); } }
  });

  $("#simulate-btn").addEventListener("click", simulate);
  addEventListener("hashchange", route);
  window.__route = route; window.__toast = toast;
  window.UI = { $, esc, taka, icon, toast, fail, main, wait, debounce, now, drawNav, parse };
  route();
})();
