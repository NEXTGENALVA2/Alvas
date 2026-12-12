/* Dakghor: hash-routed screens drawn from window.DATA, which api.js loads from the backend. Actions call window.API. */
(() => {
  const D = window.DATA;
  const $ = (s, el = document) => el.querySelector(s);
  const main = $("#main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const taka = (n) => `<span class="tk">৳</span>${Number(n).toLocaleString("en-IN")}`;
  const icon = (id, s = 18) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const ch = (key, extra = "") => { const c = D.channels[key]; return `<span class="ch">${icon(c.icon, 14)}${esc(c.label)}${extra ? `, ${esc(extra)}` : ""}</span>`; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? Math.min(ms, 60) : ms));
  const state = { details: null, drafts: {}, loaded: new Set(), reconnected: !(D.needsReconnect && D.needsReconnect.length) };
  const fail = (err) => toast(err && err.message ? err.message : "Something went wrong. Try again.");

  /* ---------- navigation ---------- */
  const NAV = [
    { label: "Conversations", items: [["messages", "Messages", "i-inbox"], ["comments", "Comments", "i-comment"]] },
    { label: "Sell", items: [["orders", "Orders", "i-box"], ["pos", "Point of sale", "i-register"], ["leads", "Leads", "i-lead"], ["inventory", "Inventory", "i-stack"], ["website", "Website", "i-globe"]] },
    { label: "Grow", items: [["ads", "Ads manager", "i-megaphone"], ["posts", "Posts", "i-post", "later"], ["automation", "Automation", "i-flow", "later"]] },
    { label: "Understand", items: [["dashboard", "Dashboard", "i-grid"], ["reports", "Profit and loss", "i-chart"], ["calls", "Call center", "i-phone"]] },
    { label: "Workspace", items: [["store", "Couriers and payments", "i-store"], ["settings", "AI and brand voice", "i-gear"]] }
  ];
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
    return { mod: parts[0] || "messages", id: parts[1], q: new URLSearchParams(query || "") };
  }

  async function route() {
    const r = parse();
    drawNav(r.mod);
    closeNav();
    const screens = { messages: inbox, comments, orders, leads, dashboard, settings };
    const fn = screens[r.mod] || (window.SCREENS && window.SCREENS[r.mod]) || later;
    if (!state.loaded.has(r.mod)) {
      main.innerHTML = skeletonPage(r.mod);
      state.loaded.add(r.mod);
      await wait(420);
      if (parse().mod !== r.mod) return;
    }
    fn(r);
    document.title = `${titleOf(r.mod)}, Dakghor prototype`;
  }
  const titleOf = (m) => NAV.flatMap((g) => g.items).find((i) => i[0] === m)?.[1] || "Messages";

  function skeletonPage(mod) {
    if (mod === "messages") return `<div class="inbox"><div class="list"><div class="list__head"><div class="skeleton"><i style="width:40%"></i></div></div><div></div><div>${Array.from({ length: 7 }, () => `<div class="skel-row"><b></b><div class="skeleton"><i></i><i></i></div></div>`).join("")}</div></div><div class="thread"></div><aside class="details"><div class="skeleton"><i></i><i></i><i></i></div></aside></div><span class="visually-hidden" role="status">Loading conversations</span>`;
    return `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 6 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">Loading</span></div>`;
  }

  /* ---------- inbox ---------- */
  const FILTERS = [["all", "All"], ["unread", "Unread"], ["awaiting", "Awaiting"], ["orders", "Orders"]];
  const filterFn = { all: () => true, unread: (c) => c.unread > 0, awaiting: (c) => c.awaiting, orders: (c) => c.tag === "Order" };
  const lastText = (c) => { const m = [...c.messages].reverse().find((x) => x.text && x.from !== "system"); return m ? (m.from === "ai" ? "AI: " : m.from === "human" ? "You: " : "") + m.text : ""; };

  function inbox(r) {
    const f = r.q.get("f") || "all";
    const term = (r.q.get("s") || "").toLowerCase();
    const list = D.conversations.filter(filterFn[f] || filterFn.all).filter((c) => !term || (c.name + lastText(c)).toLowerCase().includes(term));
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
          ${state.reconnected ? "" : `<div class="alert" role="alert">${icon("i-alert", 16)}<div><strong>WhatsApp needs reconnecting</strong><p>Meta asked us to sign in again 2 hours ago. New WhatsApp messages wait until you reconnect.</p></div><button class="btn btn--quiet btn--sm" type="button" data-reconnect>Reconnect WhatsApp</button></div>`}
          ${list.length ? `<ul class="rows" role="list">${list.map((c) => rowHtml(c, conv, f, r.q.get("s"))).join("")}</ul>` : `<div class="empty"><h2>No conversations match</h2><p>Nothing in “${esc(FILTERS.find((x) => x[0] === f)[1])}” matches “${esc(term)}”. Clear the search to see every conversation.</p><a class="btn btn--quiet btn--sm" href="#/messages?f=${f}">Clear search</a></div>`}
        </section>
        ${conv ? threadHtml(conv) : `<section class="thread"><div></div><div class="empty"><h2>Pick a conversation</h2><p>Messages from every channel land in the list on the left.</p></div><div></div></section>`}
        ${conv ? detailsHtml(conv) : ""}
      </div>`;
    if (conv) { drawNav("messages"); bindThread(conv); }
    const s = $("#conv-search");
    s.addEventListener("input", debounce(() => { location.replace(hrefFor("messages", r.id, { f, s: s.value })); setTimeout(() => { const n = $("#conv-search"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 0); }, 250));
    $("[data-reconnect]")?.addEventListener("click", () => toast("Reconnect the channel from Settings, Channels (POST /channels/meta with a fresh token)."));
    const msgs = $(".messages"); if (msgs) msgs.scrollTop = msgs.scrollHeight;
  }

  const hrefFor = (mod, id, q = {}) => { const p = new URLSearchParams(); Object.entries(q).forEach(([k, v]) => v && v !== "all" && p.set(k, v)); const qs = p.toString(); return `#/${mod}${id ? "/" + id : ""}${qs ? "?" + qs : ""}`; };

  function rowHtml(c, cur, f, s) {
    return `<li><a class="row" href="${hrefFor("messages", c.id, { f, s })}" ${cur && cur.id === c.id ? 'aria-current="true"' : ""} data-unread="${c.unread > 0}">
      <span class="avatar" aria-hidden="true">${esc(c.initials)}</span>
      <span class="row__name">${esc(c.name)}</span><span class="row__time">${esc(c.time)}</span>
      <span class="row__text" lang="${lastLang(c)}">${esc(lastText(c))}</span>
      <span class="row__meta">${ch(c.channel)}<span class="chip">${esc(c.tag)}</span>${c.awaiting ? `<span class="row__waiting">${icon("i-clock", 12)}Waiting for you</span>` : ""}${c.unread ? `<span class="count" aria-label="${c.unread} unread">${c.unread}</span>` : ""}</span>
    </a></li>`;
  }
  const lastLang = (c) => ([...c.messages].reverse().find((x) => x.text && x.from !== "system")?.lang || "en");

  function msgHtml(m, conv, isNew) {
    const nw = isNew ? " data-new" : "";
    if (m.day) return `<div class="daysep">${esc(m.day)}</div>`;
    if (m.order) return slipHtml(D.orders.find((o) => o.id === m.order), isNew);
    if (m.from === "system") return `<div class="msg msg--system"${nw}>${icon("i-alert", 14)}<span>${esc(m.text)}</span></div>`;
    const lang = m.lang ? ` lang="${m.lang}"` : "";
    if (m.from === "customer") return `<div class="msg msg--in"${nw}>${m.ad ? `<span class="msg__ad">${icon("i-post", 12)}${esc(m.ad)}</span>` : ""}<div class="bubble"${lang}>${esc(m.text)}</div><span class="msg__meta">${esc(m.time)}</span></div>`;
    const meta = m.from === "ai"
      ? `<span class="ai">Replied automatically in <span class="fig">${(m.latency || 1).toFixed(1)}&nbsp;s</span></span><span>at ${esc(m.time)}</span>${icon("i-checks", 14)}`
      : `<span>Sent by ${esc(m.by || "you")} at ${esc(m.time)}</span>${icon("i-checks", 14)}`;
    return `<div class="msg msg--out ${m.from === "human" ? "msg--human" : ""}"${nw}><div class="bubble"${lang}>${esc(m.text)}</div><span class="msg__meta">${meta}</span></div>`;
  }

  function slipHtml(o, isNew) {
    if (!o) return "";
    const sub = o.items.reduce((n, [, q, p]) => n + q * p, 0);
    return `<article class="slip"${isNew ? " data-new" : ""} aria-label="Order ${o.id}">
      <div class="slip__top"><div><h3>Order <span class="fig">${o.id}</span> placed</h3><p>${esc(o.payment)}, created by ${o.by === "AI" ? "the AI" : esc(o.by)}</p></div>${o.courier !== "Not booked" ? `<span class="pressed" aria-label="Status: booked">Booked</span>` : ""}</div>
      <table class="slip__lines"><tbody>
        ${o.items.map(([n, q, p]) => `<tr><td>${esc(n)}${q > 1 ? ` <span class="muted">x${q}</span>` : ""}</td><td class="fig">${taka(q * p)}</td></tr>`).join("")}
        <tr><td>Delivery</td><td class="fig">${taka(o.delivery)}</td></tr>
        <tr class="total"><td>Total to collect</td><td class="fig">${taka(sub + o.delivery)}</td></tr>
      </tbody></table>
      <div class="slip__courier">${icon("i-truck", 16)}<span>${o.courier === "Not booked" ? "Courier not booked yet" : `${esc(o.courier)} pickup booked, tracking <span class="fig">${esc(o.tracking)}</span>`}</span></div>
    </article>`;
  }

  function threadHtml(c) {
    const sim = D.simulated[c.id] || D.simulated.fallback;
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
          <button class="chip" type="button" data-qa="lead">${icon("i-plus", 12)}Lead</button>
          <button class="chip" type="button" data-qa="tag">Tags</button>
          <button class="chip" type="button" data-qa="assign">Assign</button>
          <button class="chip sim-chip" type="button" data-simulate>Simulate a customer</button>
          <span class="spacer"></span>
          ${c.window ? `<span class="window ${closed ? "window--closed" : ""}">${icon("i-clock", 14)}${closed ? "Reply window closed, send a template" : `<span class="fig">${esc(c.window)}</span> left to reply`}</span>` : ""}
        </div>
        ${!c.ai ? `<div class="composer__row" id="suggestions"><span class="suggest-label">Suggested replies</span>${suggestionsFor(c).map((s) => `<button class="chip" type="button" data-suggest lang="${s.lang}">${esc(s.text)}</button>`).join("")}</div>` : ""}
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

  function suggestionsFor(c) {
    if (c.id === "c4") return [{ lang: "bn", text: "দুঃখিত! চার্জারটা ৭ দিনের মধ্যে, তাই আমরা বদলে দিব। কাল কুরিয়ার পাঠাই?" }, { lang: "bn", text: "ছবি বা ভিডিও পাঠাবেন? দেখে এখনই সমাধান করছি।" }];
    if (c.id === "c6") return [{ lang: "bn-Latn", text: "50 pcs e per piece ৳290 dite parbo. Order korben?" }, { lang: "bn-Latn", text: "Ami ekhoni price ta confirm kore janacchi." }];
    return [{ lang: "en", text: "Thanks for writing, give me a minute to check." }];
  }

  function detailsHtml(c) {
    const k = c.contact;
    return `<aside class="details" aria-label="Customer details">
      <section>
        <div class="who"><span class="avatar avatar--lg" aria-hidden="true">${esc(c.initials)}</span><div><h2>${esc(c.name)}</h2><p>${esc(k.address)}</p></div></div>
        <div class="composer__row"><span class="chip chip--ink">${esc(c.tag)}</span>${ch(c.channel)}</div>
        <a class="btn btn--plain btn--sm thread__back" href="${hrefFor("messages", c.id)}">${icon("i-back", 16)}Back to the chat</a>
      </section>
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
      const latest = D.orders.find((o) => o.conversationId === c.id);
      if (k === "order") location.hash = latest ? `#/orders/${latest.id}` : "#/orders";
      else if (k === "lead") API.lead(c.id).then((r) => { toast(r.created ? `${c.name} added to Leads as New.` : `${c.name} is already in Leads.`); API.refresh(); }).catch(fail);
      else toast(k === "tag" ? "Tags open here in the build." : "Assign opens the team list in the build.");
    }));
    document.querySelectorAll("[data-suggest]").forEach((b) => b.addEventListener("click", () => { draft.value = b.textContent; state.drafts[c.id] = draft.value; autosize(draft); draft.focus(); }));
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

  async function simulate() {
    const r = parse();
    if (r.mod !== "messages") { location.hash = "#/messages/c1"; await wait(700); }
    const c = D.conversations.find((x) => x.id === parse().id) || D.conversations[0];
    if (c.window === "Closed") { toast("This WhatsApp window is closed, so the customer cannot write freely. Try another chat."); return; }
    const sim = D.simulated[c.id] || D.simulated.fallback;
    push(c, { from: "customer", lang: sim.lang, text: sim.text, time: now() });
    try { await API.simulate(c.id, sim.text); } catch (err) { fail(err); return; }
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
  const STATUS = ["Confirmed", "Pickup booked", "In transit", "Delivered"];
  function orders(r) {
    const sel = D.orders.find((o) => o.id === r.id) || D.orders[0];
    const f = r.q.get("f") || "all";
    const tabs = [["all", "All"], ["open", "Open"], ["delivered", "Delivered"], ["returned", "Returned"]];
    const pick = { all: () => true, open: (o) => ["Confirmed", "Pickup booked", "In transit"].includes(o.status), delivered: (o) => o.status === "Delivered", returned: (o) => o.status === "Returned" };
    const rows = D.orders.filter(pick[f]);
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>Orders</h1><p>Orders taken in chat by the AI or your team, and where each parcel is.</p></div>
        <div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-export>Export CSV</button></div></div>
      <div class="tabs" role="tablist" aria-label="Filter orders">${tabs.map(([k, l]) => `<a class="tab" role="tab" href="#/orders/${sel.id}${k === "all" ? "" : "?f=" + k}" aria-selected="${f === k}">${l}<span class="fig">${D.orders.filter(pick[k]).length}</span></a>`).join("")}</div>
      <div class="orders">
        <div class="table-wrap">${rows.length ? `<table class="table">
          <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col" class="hide-sm">Payment</th><th scope="col">Status</th><th scope="col" class="num">Total</th><th scope="col" class="hide-sm">Created</th></tr></thead>
          <tbody>${rows.map((o) => { const t = o.items.reduce((n, [, q, p]) => n + q * p, 0) + o.delivery; return `<tr ${o.id === sel.id ? 'aria-selected="true"' : ""} data-href="#/orders/${o.id}${f === "all" ? "" : "?f=" + f}">
            <td><a class="fig" href="#/orders/${o.id}${f === "all" ? "" : "?f=" + f}">${o.id}</a></td>
            <td>${esc(o.customer)}<br>${ch(o.channel)}</td>
            <td class="hide-sm">${esc(o.payment)}</td>
            <td>${o.status === "Delivered" ? `<span class="pressed pressed--sm">Delivered</span>` : `<span class="chip ${o.status === "Returned" ? "chip--warn" : ""}">${esc(o.status)}</span>`}</td>
            <td class="num fig">${taka(t)}</td>
            <td class="hide-sm muted">${esc(o.created)}</td></tr>`; }).join("")}</tbody></table>`
          : `<div class="empty"><h2>No returned orders</h2><p>Returns from your courier show up here with the reason the courier gave.</p></div>`}</div>
        <aside class="desk-panel" aria-label="Order ${sel.id}">
          ${slipHtml(sel)}
          <ol class="timeline">${STATUS.map((s, i) => { const idx = STATUS.indexOf(sel.status); const done = sel.status === "Returned" ? i < 3 : i <= idx; return `<li data-done="${done}">${done ? icon("i-check", 16) : `<span class="tick"></span>`}<span>${s}</span><span class="muted">${done ? (i === 0 ? esc(sel.created) : "") : ""}</span></li>`; }).join("")}${sel.status === "Returned" ? `<li data-done="true">${icon("i-alert", 16)}<span>Returned: customer refused the parcel</span><span></span></li>` : ""}</ol>
          <p class="muted" style="font-size:var(--text-sm)">Deliver to ${esc(sel.address)}</p>
          <p class="pay-state" data-state="${esc(sel.paymentStatus)}">${sel.paymentStatus === "PAID" ? `${icon("i-check", 14)}Paid in full` : sel.paymentStatus === "PARTIAL" ? `Part paid, ${taka(sel.due)} still due` : sel.source === "POS" ? "Unpaid" : `${taka(sel.due)} to collect`}${sel.source !== "ONLINE" ? ` <span class="chip chip--quiet">${sel.source === "POS" ? "Shop counter" : "Website"}</span>` : ""}</p>
          <div class="page__actions">${sel.courier === "Not booked" && sel.source !== "POS" ? `<select class="select courier-pick" id="courier-pick" aria-label="Courier"><option value="">Default courier</option></select><button class="btn btn--sm" type="button" data-book>${icon("i-truck", 16)}Book courier pickup</button>` : `<button class="btn btn--quiet btn--sm" type="button" data-print>Print invoice</button>`}<a class="btn btn--plain btn--sm" href="#/messages/${sel.conversationId || (D.conversations.find((c) => c.name === sel.customer) || {}).id || ""}">Open the chat</a></div>
          ${sel.due > 0 && !["Returned", "Cancelled"].includes(sel.status) ? `<div class="page__actions"><button class="btn btn--quiet btn--sm" type="button" data-paylink>Send payment link</button><button class="btn btn--plain btn--sm" type="button" data-record>Record a payment</button></div>` : ""}
        </aside>
      </div></div>`;
    main.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (e.target.closest("a")) return; location.hash = tr.dataset.href; }));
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
  function dashboard() {
    const ai = D.week.reduce((n, d) => n + d[1], 0), hu = D.week.reduce((n, d) => n + d[2], 0);
    const share = ai + hu ? Math.round((ai / (ai + hu)) * 100) : 0;
    const revenue = D.orders.filter((o) => o.status !== "Returned").reduce((n, o) => n + o.items.reduce((m, [, q, p]) => m + q * p, 0) + o.delivery, 0);
    const max = Math.max(250, ...D.week.map(([, a, h]) => a + h)), W = 560, H = 220, bw = 22, gap = (W - 40) / D.week.length;
    const y = (v) => H - 24 - (v / max) * (H - 40);
    const bars = D.week.map(([d, a, h], i) => { const x = 40 + i * gap + (gap - bw) / 2; const yA = y(a), yT = y(a + h); return `<rect class="bar-ai" x="${x}" y="${yA}" width="${bw}" height="${H - 24 - yA}" rx="1"/><rect class="bar-human" x="${x}" y="${yT}" width="${bw}" height="${yA - yT - 2}" rx="2"/><text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${d}</text>`; }).join("");
    const grid = [0, 100, 200].map((v) => `<line x1="40" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="30" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
    main.innerHTML = `<div class="page">
      <div class="page__head"><div><h1>This week at ${esc(D.workspace.name)}</h1><p>The last seven days, live from your workspace.</p></div>
        <fieldset class="groove"><legend>Period</legend><input type="radio" name="per" id="per1"><label for="per1">Today</label><input type="radio" name="per" id="per2" checked><label for="per2">7 days</label><input type="radio" name="per" id="per3"><label for="per3">30 days</label></fieldset></div>
      <div class="dash">
        <div>
          <div class="hero-fig"><span class="hero-fig__value fig-display">${share}<small>%</small></span><p>of customer messages were answered by the AI with no one stepping in.</p><p class="note">${ai.toLocaleString("en-IN")} of ${(ai + hu).toLocaleString("en-IN")} messages. The pilot goal is 70%.</p></div>
          <dl class="stats">
            <div class="stat"><dt>Median AI reply</dt><dd>${D.dashboard && D.dashboard.medianAiReplySeconds != null ? D.dashboard.medianAiReplySeconds + "&nbsp;s" : "–"}</dd></div>
            <div class="stat"><dt>Orders from chat</dt><dd>${D.dashboard ? D.dashboard.ordersFromChat : D.orders.length}</dd></div>
            <div class="stat"><dt>Order value</dt><dd>${taka(D.dashboard ? Math.round(D.dashboard.orderValuePaisa / 100) : revenue)}</dd></div>
          </dl>
        </div>
        <div class="chart">
          <h2>Messages per day</h2>
          <div class="legend"><span><i class="sw-ai"></i>Answered by the AI</span><span><i class="sw-human"></i>Answered by your team</span></div>
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Messages per day, AI and team, Thursday to Wednesday"><g class="grid">${grid}</g>${bars}</svg>
        </div>
      </div>
      <div>
        <h2 style="font-size:var(--text-lg);margin-bottom:var(--space-sm)">Latest orders from chat</h2>
        <table class="table"><thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Status</th><th scope="col" class="num">Total</th></tr></thead>
        <tbody>${D.orders.slice(0, 4).map((o) => `<tr data-href="#/orders/${o.id}"><td><a class="fig" href="#/orders/${o.id}">${o.id}</a></td><td>${esc(o.customer)}</td><td><span class="chip">${esc(o.status)}</span></td><td class="num fig">${taka(o.items.reduce((n, [, q, p]) => n + q * p, 0) + o.delivery)}</td></tr>`).join("")}</tbody></table>
      </div></div>`;
    main.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = tr.dataset.href; }));
  }

  /* ---------- AI settings ---------- */
  const TONES = {
    friendly: { bn: "আসসালামু আলাইকুম! Earbuds Pro এর দাম মাত্র ৳১,৮৫০। ঢাকায় ডেলিভারি ৳৬০, ক্যাশ অন ডেলিভারি আছে। নিবেন?", en: "" },
    plain: { bn: "Earbuds Pro এর দাম ৳১,৮৫০। ঢাকায় ডেলিভারি চার্জ ৳৬০, ক্যাশ অন ডেলিভারি আছে।" },
    formal: { bn: "আসসালামু আলাইকুম। Earbuds Pro এর মূল্য ৳১,৮৫০। ঢাকার ভিতরে ডেলিভারি চার্জ ৳৬০। ক্যাশ অন ডেলিভারি সুবিধা রয়েছে।" }
  };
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
          <table class="table"><thead><tr><th scope="col">Source</th><th scope="col">Type</th><th scope="col">Status</th></tr></thead>
          <tbody>${D.knowledge.map((k) => `<tr><td>${esc(k.title)}</td><td class="muted">${esc(k.type)}</td><td>${k.status === "Indexing" ? `<span class="chip">Reading now</span>` : `<span class="chip chip--quiet">${esc(k.status)}</span>`}</td></tr>`).join("")}</tbody></table>
          <div><button class="btn btn--quiet btn--sm" type="button" data-upload>${icon("i-plus", 14)}Add a file or link</button></div>
        </form>
        <div class="settings__col">
          <h2>Try it before customers do</h2>
          <p class="lead-in">Ask what a customer would ask. Nothing here is sent to anyone.</p>
          <div class="playground">
            <div class="messages" id="pg">
              <div class="msg msg--in"><div class="bubble" lang="bn">Earbuds Pro এর দাম কত?</div></div>
              <div class="msg msg--out"><div class="bubble" lang="bn" id="pg-answer">${TONES.plain.bn}</div><span class="msg__meta"><span class="ai">Preview, plain tone</span></span></div>
            </div>
            <form id="pg-form"><label class="visually-hidden" for="pg-q">Ask the AI a test question</label><input id="pg-q" class="input" placeholder="Try: Sylhet e delivery koto din?" autocomplete="off"><button class="btn btn--quiet btn--sm" type="submit">Ask</button></form>
          </div>
        </div>
      </div></div>`;
    main.querySelectorAll('input[name="tone"]').forEach((r) => r.addEventListener("change", () => {
      $("#pg-answer").textContent = TONES[r.value].bn;
      $("#pg-answer").nextElementSibling?.remove();
      $("#pg-answer").insertAdjacentHTML("afterend", `<span class="msg__meta"><span class="ai">Preview, ${r.value} tone</span></span>`);
    }));
    const S = D.aiSettings || {};
    if (S.tone) { const r = $(`#t-${S.tone.toLowerCase()}`); if (r) { r.checked = true; $("#pg-answer").textContent = TONES[r.value].bn; } }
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
    $("[data-upload]").addEventListener("click", () => {
      const title = (window.prompt("Name for this knowledge (for example: Return policy)") || "").trim(); if (!title) return;
      const content = (window.prompt("Paste the text the AI should know") || "").trim(); if (!content) return;
      API.addKnowledgeText(title, content).then(() => { toast(`${title} added. The AI is reading it.`); return API.refresh(); }).catch(fail);
    });
  }

  /* ---------- later modules ---------- */
  const LATER = {
    inventory: ["Inventory", "phase 2", ["Products, variants and stock", "Low-stock alerts the AI respects", "Import from a CSV"]],
    store: ["Store", "phase 2", ["Delivery zones and charges", "Courier accounts for your country (Steadfast and Pathao in Bangladesh, local carriers elsewhere)", "The catalog the AI quotes from"]],
    posts: ["Posts", "phase 3", ["Write once, post to every page", "A calendar of scheduled posts", "Suggested times to post"]],
    marketing: ["Marketing", "phase 3", ["Broadcasts to a segment", "WhatsApp templates", "Follow-up for ad leads"]],
    automation: ["Automation", "phase 2", ["Keyword replies", "Business hours", "Rules for handing over to people"]],
    reports: ["Reports", "phase 3", ["Response time and sentiment", "Sales by channel", "CSV export"]],
    calls: ["Call center", "phase 4", ["Call log and notes", "Click to call from a chat", "Recordings"]]
  };
  function later(r) {
    const [name, phase, list] = LATER[r.mod] || ["This page", "a later phase", []];
    main.innerHTML = `<div class="later-page"><div class="empty"><h1>${name} comes in ${phase}</h1><p>This prototype draws the inbox, comments, orders, leads, dashboard and AI settings. ${name} will hold:</p><ul>${list.map((l) => `<li>${l}</li>`).join("")}</ul><a class="btn btn--quiet btn--sm" href="#/messages">Back to the inbox</a></div></div>`;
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
    ...D.conversations.map((c) => ({ label: c.name, hint: D.channels[c.channel].label, href: `#/messages/${c.id}` })),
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
