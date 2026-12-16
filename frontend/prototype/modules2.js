/* Dakghor: Posts planner and Automation.
   Same pattern as modules.js: each screen fetches through window.API and draws into #main. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const U = () => window.UI;
  const main = () => document.getElementById("main");
  const icon = (id, s = 18) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const toast = (t) => U().toast(t);
  const fail = (e) => U().fail(e);
  const num = (n) => Number(n || 0).toLocaleString("en-IN");
  const loading = (label = "Loading") => { main().innerHTML = `<div class="page"><div class="skeleton" style="max-width:320px"><i style="height:22px"></i><i></i></div>${Array.from({ length: 5 }, () => `<div class="skeleton"><i></i><i></i></div>`).join("")}<span class="visually-hidden" role="status">${label}</span></div>`; };
  const stale = (mod) => U().parse().mod !== mod;
  const head = (title, sub, actions = "") => `<div class="page__head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${actions ? `<div class="page__actions">${actions}</div>` : ""}</div>`;
  const ago = (d) => { if (!d) return "never"; const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
  const SCREENS = (window.SCREENS = window.SCREENS || {});
  const live = {};
  window.__onLive = (kind, data) => { try { live[kind] && live[kind](data); } catch {} };

  /* =====================================================================
     POSTS: planner calendar, composer with AI captions, results
     ===================================================================== */
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // Platform names, badges and colours come from the backend (GET /channels/platforms, loaded by api.js).
  const platformOf = (type) => (window.DATA.platforms || []).find((p) => p.type === type) || { type, label: type, plural: type, short: type.slice(0, 2).toLowerCase(), color: "oklch(50% 0.02 80)" };
  const badge = (type, text) => { const p = platformOf(type); return `<span class="badge-ch" style="background:${esc(p.color)}" title="${esc(p.label)}">${esc(text ?? p.short)}</span>`; };
  const FORMATS = [["post", "Post"], ["reel", "Reel / video"], ["story", "Story"]];
  const handles = (s) => String(s || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  /* The text each platform gets and how it counts it, as the server does (channels/postText.ts). */
  const URLS = /https?:\/\/\S+/g;
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  function textFor(c, f, caption) {
    let t = String(caption ?? f.caption).trim();
    if (c.type === "PINTEREST" || c.type === "REDDIT") { const lines = t.split(/\r?\n/); const i = lines.findIndex((l) => l.trim()); const body = lines.slice(i + 1).join("\n").trim(); t = c.type === "PINTEREST" ? body || t : body; }
    const tags = [...new Set([...f.mentions, ...f.collaborators].map((m) => m.trim().replace(/^@/, "")).filter(Boolean))];
    if (tags.length) t += `\n\n${tags.map((m) => "@" + m).join(" ")}`;
    const short = ["X", "THREADS", "MASTODON", "BLUESKY", "DISCORD"].includes(c.type);
    if (short && f.link && !t.includes(f.link)) t += `\n${f.link}`;
    if (((short && !c.video) || c.type === "GOOGLE_BUSINESS") && f.videoUrl && !t.includes(f.videoUrl)) t += `\n${f.videoUrl}`;
    return t;
  }
  function measure(type, text) {
    if (type === "X" || type === "MASTODON") return [...text.replace(URLS, "x".repeat(23))].length;
    if (type === "BLUESKY" && seg) return [...seg.segment(text)].length;
    return [...text].length;
  }
  const captionFor = (c, f) => (f.custom && (f.perChannel[c.id] || {}).caption?.trim()) || f.caption;
  const limitOf = (c, f) => (f.mediaUrls.length && c.maxCharsWithMedia ? c.maxCharsWithMedia : c.maxChars);
  // The same checks the server runs (postProblem), so the composer can warn before posting.
  function postProblem(c, f) {
    const fmt = f.format || "post", pics = f.mediaUrls.length, video = !!f.videoUrl, label = c.platform || c.place;
    if (!c.formats.includes(fmt)) return `${label} cannot post a ${fmt} from here`;
    if (fmt === "reel" && !video) return "A reel needs a video link";
    if (fmt === "story" && !pics && !(c.type === "INSTAGRAM" && video)) return `A ${label} story needs a picture`;
    if (c.needs === "video" && !video) return `${label} needs a video link`;
    if (c.needs === "image" && !pics) return `${label} needs a picture`;
    if (c.needs === "media" && !pics && !(video && c.video)) return `${label} needs ${c.video ? "a picture or a video" : "a picture"}`;
    if (c.maxChars) { const n = measure(c.type, textFor(c, f, captionFor(c, f))), lim = limitOf(c, f); if (n > lim) return `${label} allows ${lim.toLocaleString("en-IN")} characters and this is ${n.toLocaleString("en-IN")}: write a shorter caption for it with “Change the caption for each page”`; }
    if (pics > (c.maxImages ?? 10) && c.maxImages) return `${label} takes ${c.maxImages === 1 ? "one picture" : `up to ${c.maxImages} pictures`}; the first ${c.maxImages === 1 ? "one" : c.maxImages} will be used`;
    return null;
  }
  /** Characters used against each picked page's limit, for the pages with a tight one. */
  function limitsHtml(pages, f) {
    const tight = pages.filter((c) => c.maxChars && c.maxChars <= 5000);
    if (!tight.length) return "";
    return `<span class="char-limits">${tight.map((c) => { const n = measure(c.type, textFor(c, f, captionFor(c, f))), lim = limitOf(c, f); return `<span class="char-limit ${n > lim ? "is-over" : n > lim * 0.9 ? "is-near" : ""}" data-lim="${c.id}">${badge(c.type)}<span class="fig">${n.toLocaleString("en-IN")}/${lim.toLocaleString("en-IN")}</span></span>`; }).join("")}</span>`;
  }
  const STATUS = { DRAFT: ["Draft", ""], SCHEDULED: ["Scheduled", "chip--ink"], PUBLISHING: ["Publishing", "chip--ink"], PUBLISHED: ["Published", "chip--ok"], PARTIAL: ["Partly published", "chip--warn"], FAILED: ["Failed", "chip--warn"] };
  const ps = { month: null, data: null, channels: [], products: [], published: [], best: null, form: null, options: [] };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const localInput = (d) => `${ymd(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const timeOf = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const dateOf = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const chName = (id) => ps.channels.find((c) => c.id === id);
  const firstLine = (t) => (String(t || "").split(/\n/).find((l) => l.trim()) || "Post").slice(0, 70);

  SCREENS.posts = async (r) => {
    const m = r.q.get("m");
    const now = new Date();
    const [y, mo] = m ? m.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
    ps.month = new Date(y, mo - 1, 1);
    if (!ps.data) loading("Loading the planner");
    const from = new Date(y, mo - 1, 1), to = new Date(y, mo, 1);
    try {
      [ps.data, ps.channels, ps.published, ps.best, ps.products] = await Promise.all([
        API.get(`/posts/planner?from=${from.toISOString()}&to=${to.toISOString()}`),
        API.get("/posts/channels"),
        API.get("/posts/published?limit=12"),
        ps.best ? Promise.resolve(ps.best) : API.get("/posts/best-times"),
        ps.products.length ? Promise.resolve(ps.products) : API.get("/products"),
      ]);
    } catch (e) { fail(e); return; }
    if (stale("posts")) return;
    const id = r.q.get("id");
    if (id) {
      const p = [...ps.data.planned, ...ps.data.drafts].find((x) => x.id === id) || (await API.get(`/posts/scheduled/${id}`).catch(() => null));
      ps.form = p ? formFrom(p) : null;
    } else if (r.q.get("new") != null) {
      if (!ps.form || ps.form.id) ps.form = blankForm(r.q.get("day"));
    } else ps.form = null;
    drawPosts();
  };
  live.post = () => { if (U().parse().mod === "posts" && !ps.form) SCREENS.posts(U().parse()); };

  function blankForm(day) {
    let at = new Date(Date.now() + 3600_000);
    const b = ps.best && ps.best.best && ps.best.best[0];
    if (day) { at = new Date(`${day}T${String(b ? b.hour : 20).padStart(2, "0")}:00`); if (at < new Date()) at = new Date(Date.now() + 3600_000); }
    at.setMinutes(0, 0, 0);
    return { id: null, caption: "", mediaUrls: [], link: "", channelIds: ps.channels.filter((c) => c.canPost && ["MESSENGER", "INSTAGRAM"].includes(c.type)).map((c) => c.id).slice(0, 4), productId: "", action: day ? "schedule" : "now", scheduledAt: localInput(at), status: "DRAFT", results: [], format: "post", videoUrl: "", perChannel: {}, custom: false, collaborators: [], mentions: [], firstComment: "" };
  }
  const formFrom = (p) => ({ id: p.id, caption: p.caption, mediaUrls: [...p.mediaUrls], link: p.link || "", channelIds: [...p.channelIds], productId: p.productId || "", format: p.format || "post", videoUrl: p.videoUrl || "", perChannel: { ...(p.perChannel || {}) }, custom: Object.values(p.perChannel || {}).some((x) => x && x.caption), collaborators: [...(p.collaborators || [])], mentions: [...(p.mentions || [])], firstComment: p.firstComment || "", action: p.status === "SCHEDULED" ? "schedule" : "draft", scheduledAt: localInput(p.scheduledAt ? new Date(p.scheduledAt) : new Date(Date.now() + 3600_000)), status: p.status, results: p.results, publishedAt: p.publishedAt });

  // Replacing the page blurs the focused field, which fires its "change" and would redraw again mid-draw.
  let drawing = false;
  function drawPosts() {
    if (drawing) return;
    drawing = true;
    try { drawPostsNow(); } finally { drawing = false; }
  }
  function drawPostsNow() {
    const d = ps.data;
    const monthLabel = ps.month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const shift = (n) => { const x = new Date(ps.month.getFullYear(), ps.month.getMonth() + n, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; };
    const weekEnd = Date.now() + 7 * 86400_000;
    const upcoming = d.planned.filter((p) => p.status === "SCHEDULED" && new Date(p.scheduledAt) < weekEnd).length;
    const out = d.planned.filter((p) => ["PUBLISHED", "PARTIAL"].includes(p.status)).length + d.external.length;
    const reach = ps.published.length ? Math.round(ps.published.reduce((n, p) => n + p.reach, 0) / ps.published.length) : 0;
    const waiting = ps.published.reduce((n, p) => n + p.waiting, 0);
    const failed = d.planned.filter((p) => ["FAILED", "PARTIAL"].includes(p.status));
    main().innerHTML = `<div class="page posts-page">
      ${head("Posts", `Write once and post to every page and account you pick (${esc((window.DATA.platforms || []).filter((p) => p.post).map((p) => p.label).join(", "))}): posts, reels and stories, with collabs and tags.`, `
        <div class="month-nav"><a class="icon-btn" href="#/posts?m=${shift(-1)}" aria-label="Previous month">${icon("i-back", 18)}</a><strong>${monthLabel}</strong><a class="icon-btn flip" href="#/posts?m=${shift(1)}" aria-label="Next month">${icon("i-back", 18)}</a></div>
        <a class="btn btn--sm" href="#/posts?m=${shift(0)}&new">${icon("i-plus", 16)}New post</a>`)}
      <dl class="kpis"><div><dt>Scheduled, next 7 days</dt><dd class="fig">${upcoming}</dd></div><div><dt>Posted in ${ps.month.toLocaleDateString("en-GB", { month: "long" })}</dt><dd class="fig">${out}</dd></div><div><dt>Average reach per post</dt><dd class="fig">${num(reach)}</dd></div><div><dt>Comments waiting</dt><dd class="fig">${waiting ? `<a href="#/comments">${waiting}</a>` : 0}</dd></div></dl>
      ${failed.length ? `<div class="alert" role="alert">${icon("i-alert", 16)}<div><strong>${failed.length} post${failed.length > 1 ? "s" : ""} did not go out everywhere</strong><p>${failed.map((p) => `<a href="#/posts?m=${shift(0)}&id=${p.id}">${esc(firstLine(p.caption))}</a>`).join(", ")}. Open one to see why and try again.</p></div></div>` : ""}
      <div class="orders">
        <div class="posts-main">
          ${calendarHtml()}
          <section><div class="section-head"><h2 class="h-sm">How your posts did</h2><a class="btn btn--plain btn--sm" href="#/comments">All comments</a></div>
            ${ps.published.length ? `<div class="post-cards">${ps.published.map(postCard).join("")}</div>` : `<div class="empty"><p>Published posts show up here with their reach, likes and comments.</p></div>`}</section>
        </div>
        <aside class="desk-panel posts-side" aria-label="${ps.form ? "Post editor" : "Planning help"}">${ps.form ? composerHtml() : sideHtml()}</aside>
      </div></div>`;
    bindPosts();
  }

  function calendarHtml() {
    const y = ps.month.getFullYear(), m = ps.month.getMonth();
    const start = new Date(y, m, 1 - new Date(y, m, 1).getDay());
    const today = ymd(new Date());
    const byDay = {};
    const add = (k, item) => ((byDay[k] = byDay[k] || []).push(item));
    for (const p of ps.data.planned) add(ymd(new Date(p.publishedAt || p.scheduledAt)), { kind: "planned", p });
    for (const p of ps.data.external) add(ymd(new Date(p.postedAt)), { kind: "external", p });
    const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    const trimmed = cells[35].getMonth() !== m ? cells.slice(0, 35) : cells;
    const mq = `${y}-${String(m + 1).padStart(2, "0")}`;
    return `<div class="cal" role="grid" aria-label="Post calendar">
      ${DAYS.map((d) => `<div class="cal__dow" role="columnheader">${d}</div>`).join("")}
      ${trimmed.map((day) => {
        const k = ymd(day), items = (byDay[k] || []).sort((a, b) => new Date(a.p.publishedAt || a.p.scheduledAt || a.p.postedAt) - new Date(b.p.publishedAt || b.p.scheduledAt || b.p.postedAt));
        const past = k < today;
        return `<div class="cal__day ${day.getMonth() !== m ? "is-out" : ""} ${k === today ? "is-today" : ""}" role="gridcell">
          <div class="cal__num"><span>${day.getDate()}</span>${past ? "" : `<a class="cal__add" href="#/posts?m=${mq}&new&day=${k}" aria-label="New post on ${dateOf(day)}">${icon("i-plus", 12)}</a>`}</div>
          ${items.slice(0, 3).map(({ kind, p }) => kind === "planned"
            ? `<a class="cal__item st-${p.status.toLowerCase()}" href="#/posts?m=${mq}&id=${p.id}" title="${esc(firstLine(p.caption))}"><span class="fig">${timeOf(p.publishedAt || p.scheduledAt)}</span>${esc(firstLine(p.caption))}</a>`
            : `<span class="cal__item st-external" title="Posted directly on ${esc(p.channel.name)}"><span class="fig">${timeOf(p.postedAt)}</span>${esc(p.title)}</span>`).join("")}
          ${items.length > 3 ? `<span class="cal__more">+${items.length - 3} more</span>` : ""}
        </div>`;
      }).join("")}</div>
      <div class="legend cal__legend"><span><i class="st-scheduled"></i>Scheduled</span><span><i class="st-published"></i>Published</span><span><i class="st-failed"></i>Needs attention</span><span><i class="st-external"></i>Posted on the page directly</span></div>`;
  }

  function postCard(p) {
    const ch = p.channel;
    return `<article class="post-card">
      ${p.mediaUrl ? `<img src="${esc(p.mediaUrl)}" alt="" loading="lazy">` : `<div class="post-card__ph">${esc(firstLine(p.caption || p.title).slice(0, 1))}</div>`}
      <div class="post-card__body">${badge(ch.type, ch.name)}<span class="muted">${dateOf(p.postedAt)}</span>
        <p>${esc((p.caption || p.title).slice(0, 110))}</p>
        <dl class="post-card__stats"><div><dt>Reach</dt><dd class="fig">${num(p.reach)}</dd></div><div><dt>Likes</dt><dd class="fig">${num(p.likes)}</dd></div><div><dt>Comments</dt><dd class="fig">${num(p.comments)}</dd></div></dl>
        ${p.waiting ? `<a class="chip chip--warn" href="#/comments">${p.waiting} waiting for you</a>` : p.comments ? `<span class="chip">${p.replied} answered${p.hidden ? `, ${p.hidden} hidden` : ""}</span>` : ""}
        <div class="post-card__act">${p.url ? `<a class="btn btn--plain btn--sm" href="${esc(p.url)}" target="_blank" rel="noopener">Open ${icon("i-ext", 12)}</a>` : ""}<button class="btn btn--plain btn--sm" type="button" data-simc="${p.id}" title="Test mode: pretend a customer commented">Test a comment</button></div></div>
    </article>`;
  }

  function sideHtml() {
    const b = ps.best;
    const max = Math.max(1, ...b.grid.flat());
    const order = [6, 0, 1, 2, 3, 4, 5]; // Saturday first, the Bangladeshi week
    return `<div class="side-block"><h2 class="h-sm">${icon("i-clock", 16)} Best times to post</h2>
        <p class="muted">${b.fromHistory ? `When your customers wrote to you in the last 60 days (${num(b.sample)} messages and comments).` : "Not enough history yet, so these are times that work for most shops in Bangladesh."}</p>
        <div class="best">${b.best.map((s) => `<span class="chip chip--ink">${esc(s.label)}</span>`).join("")}</div>
        ${b.fromHistory ? `<div class="heat" aria-label="Activity by day and hour">${order.map((d) => `<div class="heat__row"><span>${DAYS[d]}</span>${b.grid[d].map((n, h) => `<i style="--a:${(n / max).toFixed(2)}" title="${DAYS[d]} ${h}:00, ${n}"></i>`).join("")}</div>`).join("")}<div class="heat__row heat__axis"><span></span>${[0, 6, 12, 18].map((h) => `<b style="grid-column:${h + 2}">${h}</b>`).join("")}</div></div>` : ""}
      </div>
      <div class="side-block"><div class="section-head"><h2 class="h-sm">Drafts</h2><span class="muted fig">${ps.data.drafts.length}</span></div>
        ${ps.data.drafts.length ? `<ul class="mini-list">${ps.data.drafts.map((p) => `<li><a href="#/posts?id=${p.id}">${esc(firstLine(p.caption))}</a><span class="muted">${ago(p.updatedAt)}</span></li>`).join("")}</ul>` : `<p class="muted">Ideas you save without a date wait here.</p>`}
      </div>
      <div class="side-block"><h2 class="h-sm">Pages</h2><ul class="mini-list">${ps.channels.map((c) => `<li>${badge(c.type)}${esc(c.name)}<span class="muted">${c.canPost ? (c.note ? esc(c.note) : "ready") : "can't post"}</span></li>`).join("")}</ul></div>`;
  }

  function composerHtml() {
    const f = ps.form;
    const done = ["PUBLISHED", "PUBLISHING"].includes(f.status);
    const igOn = f.channelIds.some((id) => (chName(id) || {}).type === "INSTAGRAM");
    const prod = ps.products.find((p) => p.id === f.productId);
    const pages = ps.channels.filter((c) => f.channelIds.includes(c.id));
    const problems = pages.map((c) => [c, postProblem(c, f)]).filter(([, p]) => p);
    const collabOk = pages.some((c) => c.collab), fcOk = pages.some((c) => c.firstComment);
    const groups = (window.DATA.platforms || []).filter((p) => p.post).map((p) => [p.type, ps.channels.filter((c) => c.type === p.type)]).filter(([, l]) => l.length);
    const bestChips = (ps.best.best || []).map((s) => {
      const now = new Date(); const d = new Date(now); d.setHours(s.hour, 0, 0, 0);
      let add = (s.day - now.getDay() + 7) % 7; if (add === 0 && d < now) add = 7; d.setDate(d.getDate() + add);
      return `<button class="chip" type="button" data-when="${localInput(d)}">${esc(s.label)}</button>`;
    }).join("");
    return `<div class="panel-head"><div><span class="muted">${f.id ? (STATUS[f.status] || [f.status])[0] : "New post"}</span><h2>${f.id ? esc(firstLine(f.caption)) : "Write a post"}</h2></div><a class="btn btn--plain btn--sm" href="#/posts">Close</a></div>
      ${f.results && f.results.length ? `<ul class="results">${f.results.map((x) => { const c = chName(x.channelId); return `<li class="${x.ok ? "ok" : "bad"}">${x.ok ? icon("i-check", 14) : icon("i-alert", 14)}<strong>${esc(c ? c.name : "Removed page")}</strong>${x.ok ? (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">View</a>` : `<span class="muted">posted</span>`) : `<span>${esc(x.error)}</span>`}</li>`; }).join("")}</ul>` : ""}
      <form class="block-form composer-form" id="post-form" novalidate>
        <fieldset class="pages-pick pages-pick--grouped" ${done ? "disabled" : ""}><legend class="field__label">Post to <span class="muted">(${pages.length} selected)</span></legend>
          ${groups.map(([t, list]) => { const ok = list.filter((c) => c.canPost); const all = ok.length && ok.every((c) => f.channelIds.includes(c.id)); return `<div class="pp-group"><div class="pp-group__head">${badge(t)}<span>${esc(platformOf(t).plural)}</span>${ok.length > 1 ? `<button class="linkish" type="button" data-allpl="${t}">${all ? "None" : "All"}</button>` : ""}</div>
            <div class="pp-group__list">${list.map((c) => `<label class="check ${c.canPost ? "" : "is-off"}" title="${esc(c.note || (c.canPost ? "" : c.status !== "CONNECTED" ? "Disconnected: reconnect it in Channels" : `${c.place} has no page to post on`))}"><input type="checkbox" name="ch" value="${c.id}" ${f.channelIds.includes(c.id) ? "checked" : ""} ${c.canPost ? "" : "disabled"}>${esc(c.name)}</label>`).join("")}</div></div>`; }).join("")}
          <a class="linkish pp-more" href="#/channels">Add more pages and accounts</a>
        </fieldset>
        ${done ? "" : `<fieldset class="groove fmt"><legend>Format</legend>${FORMATS.map(([k, l]) => `<input type="radio" name="fmt" id="fmt-${k}" value="${k}" ${f.format === k ? "checked" : ""}><label for="fmt-${k}">${l}</label>`).join("")}</fieldset>`}
        <div class="ai-box">
          <div class="two"><div class="field"><label for="pf-prod">About a product</label><select id="pf-prod" class="select" ${done ? "disabled" : ""}><option value="">None</option>${ps.products.filter((p) => p.active !== false).map((p) => `<option value="${p.id}" ${p.id === f.productId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="pf-lang">Language</label><select id="pf-lang" class="select"><option value="bn">বাংলা</option><option value="bn-Latn">Banglish</option><option value="en">English</option></select></div></div>
          <div class="field"><label for="pf-brief">What's it about? <span class="muted">(for the AI)</span></label><div class="row-input"><input id="pf-brief" class="input" placeholder="Eid offer, 10% off all chargers till Friday"><select id="pf-tone" class="select" aria-label="Tone"><option value="friendly">Friendly</option><option value="offer">Offer</option><option value="premium">Premium</option><option value="short">Short</option></select><button class="btn btn--quiet btn--sm" type="button" data-ai ${done ? "disabled" : ""}>${icon("i-spark", 14)}Write</button></div></div>
          ${ps.options.length ? `<div class="ai-options">${ps.options.map((o, i) => `<button type="button" class="ai-option" data-opt="${i}">${esc(o)}</button>`).join("")}</div>` : ""}
        </div>
        <div class="field"><label for="pf-cap">Caption</label><textarea id="pf-cap" class="textarea" rows="6" maxlength="5000" ${done ? "readonly" : ""} placeholder="Write the post, or let the AI draft it above">${esc(f.caption)}</textarea><span class="field__help fig" id="pf-count">${[...f.caption].length.toLocaleString("en-IN")} characters</span><span id="pf-limits">${limitsHtml(pages, f)}</span></div>
        ${pages.length > 1 || f.custom ? `<label class="check check--block"><input type="checkbox" id="pf-custom" ${f.custom ? "checked" : ""} ${done ? "disabled" : ""}><span><strong>Change the caption for each page</strong><span class="muted">Empty boxes use the caption above.</span></span></label>` : ""}
        ${f.custom ? `<div class="per-page">${pages.map((c) => `<div class="field"><label for="pc-${c.id}">${badge(c.type)} ${esc(c.name)}${c.maxChars && c.maxChars <= 5000 ? ` <span class="muted">(up to ${c.maxChars.toLocaleString("en-IN")})</span>` : ""}</label><textarea id="pc-${c.id}" class="textarea" rows="3" data-pc="${c.id}" ${done ? "readonly" : ""} placeholder="Same as the main caption">${esc((f.perChannel[c.id] || {}).caption || "")}</textarea></div>`).join("")}</div>` : ""}
        <div class="field"><label for="pf-media">Pictures</label><textarea id="pf-media" class="textarea fig" rows="2" ${done ? "readonly" : ""} placeholder="One https:// picture link per line">${esc(f.mediaUrls.join("\n"))}</textarea>
          <span class="field__help">${igOn && !f.videoUrl ? "Instagram needs a picture or a video. " : ""}${prod && prod.images && prod.images.length ? `<button class="linkish" type="button" data-prodimg>Use the ${esc(prod.name)} pictures</button>` : `Up to ${Math.min(10, ...pages.map((c) => c.maxImages || 10).filter((n) => n > 0), 10)}${pages.some((c) => c.maxImages && c.maxImages < 10) ? ` (${pages.filter((c) => c.maxImages && c.maxImages < 10).map((c) => `${esc(c.platform)} ${c.maxImages}`).filter((v, i, a) => a.indexOf(v) === i).join(", ")})` : ""}.`}</span>
          ${f.mediaUrls.length ? `<div class="thumbs">${f.mediaUrls.map((u) => `<img src="${esc(u)}" alt="">`).join("")}</div>` : ""}</div>
        <div class="field"><label for="pf-video">Video link ${f.format === "reel" || pages.some((c) => c.needsVideo) ? "" : `<span class="muted">(optional)</span>`}</label><input id="pf-video" class="input fig" ${done ? "readonly" : ""} value="${esc(f.videoUrl)}" placeholder="https://… .mp4"><span class="field__help">A public .mp4 link. Reels, TikTok and YouTube Shorts need it.${pages.some((c) => !c.video) ? ` ${esc([...new Set(pages.filter((c) => !c.video).map((c) => c.platform))].join(", "))} get the link in the text instead.` : ""}</span></div>
        ${problems.length ? `<div class="alert pp-warn" role="alert">${icon("i-alert", 16)}<div><strong>${problems.length === 1 ? "One page" : `${problems.length} pages`} will not take this ${f.format === "reel" ? "reel" : f.format}</strong><p>${problems.map(([c, p]) => `${esc(c.name)}: ${esc(p)}`).join(". ")}.</p></div></div>` : ""}
        <details class="pp-extra" ${f.collaborators.length || f.mentions.length || f.firstComment ? "open" : ""}><summary>Collab, tags and first comment</summary>
          <div class="field"><label for="pf-collab">Collab with <span class="muted">(Instagram, up to 3)</span></label><input id="pf-collab" class="input" ${done ? "readonly" : ""} value="${esc(f.collaborators.join(", "))}" placeholder="@partnershop, @influencer"><span class="field__help">${collabOk ? "They get an invite; when they accept, the post shows on both profiles." : "Pick an Instagram account to use collabs. On Facebook, tag the page below instead."}</span></div>
          <div class="field"><label for="pf-mention">Tag pages or people</label><input id="pf-mention" class="input" ${done ? "readonly" : ""} value="${esc(f.mentions.join(", "))}" placeholder="@brandpage, @friend"><span class="field__help">Instagram tags them on the picture. Facebook, Telegram and TikTok add them to the caption.</span></div>
          <div class="field"><label for="pf-fc">First comment</label><textarea id="pf-fc" class="textarea" rows="2" ${done ? "readonly" : ""} placeholder="e.g. Order: inbox us or call 01XXXXXXXXX">${esc(f.firstComment)}</textarea><span class="field__help">${fcOk ? `Posted under the post right after it goes up (${esc([...new Set(pages.filter((c) => c.firstComment).map((c) => c.platform))].join(", "))}).` : `Only ${esc((window.DATA.platforms || []).filter((p) => p.post && p.post.firstComment).map((p) => p.label).join(", "))}.`}</span></div>
        </details>
        <div class="field"><label for="pf-link">Link <span class="muted">(optional)</span></label><input id="pf-link" class="input" ${done ? "readonly" : ""} value="${esc(f.link)}" placeholder="https://your-shop/p/GAN-65"></div>
        ${done ? "" : `<fieldset class="groove when"><legend>When</legend>
          ${[["now", "Post now"], ["schedule", "Schedule"], ["draft", "Save draft"]].map(([k, l]) => `<input type="radio" name="when" id="w-${k}" value="${k}" ${f.action === k ? "checked" : ""}><label for="w-${k}">${l}</label>`).join("")}</fieldset>
          <div class="field when-at" ${f.action === "schedule" ? "" : "hidden"}><label for="pf-at">Date and time</label><input id="pf-at" class="input" type="datetime-local" value="${esc(f.scheduledAt)}"><div class="best">${bestChips}</div></div>`}
        <div class="preview-card" aria-label="Preview">
          <div class="preview-card__head"><span class="avatar avatar--sm">${esc((pages[0] ? pages[0].name : "S").slice(0, 1))}</span><div><strong>${esc(pages[0] ? pages[0].name : "Your page")}</strong><span class="muted">${f.action === "schedule" ? dateOf(f.scheduledAt) : "Just now"} · 🌐</span></div></div>
          <p id="pv-text">${esc(f.caption || "Your caption shows here.").replace(/\n/g, "<br>")}</p>
          ${f.mediaUrls.length ? `<div class="preview-card__media n${Math.min(f.mediaUrls.length, 4)}">${f.mediaUrls.slice(0, 4).map((u) => `<img src="${esc(u)}" alt="">`).join("")}</div>` : f.videoUrl ? `<div class="preview-card__video">${icon("i-play", 22)}<span>${f.format === "reel" ? "Reel" : "Video"}</span></div>` : ""}
          ${f.collaborators.length || f.mentions.length ? `<p class="muted preview-card__tags">${f.collaborators.length ? `With ${esc(f.collaborators.join(", "))}` : ""}${f.collaborators.length && f.mentions.length ? " · " : ""}${f.mentions.length ? `Tagged ${esc(f.mentions.join(", "))}` : ""}</p>` : ""}
          ${f.firstComment ? `<p class="preview-card__fc"><strong>${esc(pages[0] ? pages[0].name : "Your page")}</strong> ${esc(f.firstComment)}</p>` : ""}
        </div>
        <div class="page__actions">
          ${done ? `<button class="btn btn--sm" type="button" data-dup>${icon("i-copy", 14)}Post again</button>` : `<button class="btn btn--sm" type="submit" data-go>${f.action === "now" ? "Publish now" : f.action === "schedule" ? "Schedule" : "Save draft"}</button>`}
          ${f.id && ["FAILED", "PARTIAL"].includes(f.status) ? `<button class="btn btn--quiet btn--sm" type="button" data-retry>Try again</button>` : ""}
          ${f.id && !done ? `<button class="btn btn--plain btn--sm" type="button" data-dup>${icon("i-copy", 14)}Duplicate</button>` : ""}
          ${f.id ? `<button class="btn btn--plain btn--sm danger" type="button" data-del>${icon("i-trash", 14)}${done ? "Remove from planner" : "Delete"}</button>` : ""}
        </div>
      </form>`;
  }

  function readForm() {
    const f = ps.form;
    f.channelIds = $$('input[name="ch"]:checked').map((x) => x.value);
    f.caption = $("#pf-cap").value;
    f.mediaUrls = $("#pf-media").value.split(/\n/).map((x) => x.trim()).filter(Boolean);
    f.link = $("#pf-link").value.trim();
    f.productId = $("#pf-prod").value;
    const w = $('input[name="when"]:checked'); if (w) f.action = w.value;
    const fm = $('input[name="fmt"]:checked'); if (fm) f.format = fm.value;
    f.videoUrl = $("#pf-video").value.trim();
    f.collaborators = handles($("#pf-collab").value).slice(0, 3);
    f.mentions = handles($("#pf-mention").value).slice(0, 20);
    f.firstComment = $("#pf-fc").value.trim();
    if ($("#pf-custom")) f.custom = $("#pf-custom").checked;
    $$("[data-pc]").forEach((t) => { f.perChannel[t.dataset.pc] = { caption: t.value }; });
    if ($("#pf-at")) f.scheduledAt = $("#pf-at").value;
  }

  function bindPosts() {
    $$("[data-simc]").forEach((b) => b.addEventListener("click", async () => {
      const text = prompt("Write a test comment, as if a customer posted it (for example: dam koto?)", "dam koto?");
      if (!text) return;
      try { const c = await API.post(`/posts/${b.dataset.simc}/simulate-comment`, { text, author: "Test customer" }); toast(c.state === "REPLIED" ? `Answered: “${(c.reply || "").slice(0, 60)}”` : c.state === "HIDDEN" ? "The comment was hidden as spam." : "The comment is waiting in Comments."); SCREENS.posts(U().parse()); } catch (e) { fail(e); }
    }));
    const form = $("#post-form"); if (!form) return;
    const f = ps.form;
    const redraw = () => { if (drawing) return; readForm(); drawPosts(); };
    $$('input[name="ch"]').forEach((x) => x.addEventListener("change", redraw));
    $$('input[name="when"]').forEach((x) => x.addEventListener("change", redraw));
    $$('input[name="fmt"]').forEach((x) => x.addEventListener("change", redraw));
    ["#pf-video", "#pf-collab", "#pf-mention", "#pf-fc"].forEach((sel) => $(sel)?.addEventListener("change", redraw));
    $("#pf-custom")?.addEventListener("change", redraw);
    $$("[data-allpl]").forEach((b) => b.addEventListener("click", () => {
      readForm();
      const ids = ps.channels.filter((c) => c.type === b.dataset.allpl && c.canPost).map((c) => c.id);
      const all = ids.every((id) => f.channelIds.includes(id));
      f.channelIds = all ? f.channelIds.filter((id) => !ids.includes(id)) : [...new Set([...f.channelIds, ...ids])];
      drawPosts();
    }));
    $("#pf-prod").addEventListener("change", redraw);
    $("#pf-media").addEventListener("change", redraw);
    const pickedPages = () => ps.channels.filter((c) => f.channelIds.includes(c.id));
    $("#pf-cap").addEventListener("input", (e) => { f.caption = e.target.value; $("#pf-count").textContent = `${[...f.caption].length.toLocaleString("en-IN")} characters`; $("#pf-limits").innerHTML = limitsHtml(pickedPages(), f); $("#pv-text").innerHTML = esc(f.caption || "Your caption shows here.").replace(/\n/g, "<br>"); });
    $$("[data-pc]").forEach((t) => t.addEventListener("input", () => { f.perChannel[t.dataset.pc] = { caption: t.value }; $("#pf-limits").innerHTML = limitsHtml(pickedPages(), f); }));
    $$("[data-when]").forEach((b) => b.addEventListener("click", () => { $("#pf-at").value = b.dataset.when; }));
    $("[data-prodimg]")?.addEventListener("click", () => { readForm(); const p = ps.products.find((x) => x.id === f.productId); f.mediaUrls = [...new Set([...f.mediaUrls, ...(p.images || [])])].slice(0, 10); drawPosts(); });
    $$("[data-opt]").forEach((b) => b.addEventListener("click", () => { readForm(); f.caption = ps.options[+b.dataset.opt]; ps.options = []; drawPosts(); }));
    $("[data-ai]")?.addEventListener("click", async (e) => {
      readForm();
      const btn = e.currentTarget; btn.disabled = true; btn.setAttribute("aria-busy", "true");
      try {
        const res = await API.post("/posts/caption", { productId: f.productId || null, brief: $("#pf-brief").value.trim() || null, language: $("#pf-lang").value, tone: $("#pf-tone").value });
        ps.options = res.options;
        if (res.image && !f.mediaUrls.length) f.mediaUrls = [res.image];
        const lang = $("#pf-lang").value, tone = $("#pf-tone").value, brief = $("#pf-brief").value;
        drawPosts();
        $("#pf-lang").value = lang; $("#pf-tone").value = tone; $("#pf-brief").value = brief;
      } catch (err) { btn.disabled = false; btn.removeAttribute("aria-busy"); fail(err); }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); readForm();
      const btn = form.querySelector("[data-go]"); btn.disabled = true; btn.setAttribute("aria-busy", "true");
      // Only pages still selected keep their own caption; with "change for each page" off, none do.
      const perChannel = f.custom ? Object.fromEntries(f.channelIds.filter((id) => (f.perChannel[id] || {}).caption?.trim()).map((id) => [id, { caption: f.perChannel[id].caption.trim() }])) : {};
      const bad = ps.channels.filter((c) => f.channelIds.includes(c.id)).map((c) => postProblem(c, f)).filter(Boolean);
      if (bad.length && f.action !== "draft") { btn.disabled = false; btn.removeAttribute("aria-busy"); toast(`Fix this first: ${bad[0]}.`); return; }
      const body = { caption: f.caption, mediaUrls: f.mediaUrls, link: f.link || null, channelIds: f.channelIds, productId: f.productId || null, action: f.action, scheduledAt: f.action === "schedule" && f.scheduledAt ? new Date(f.scheduledAt).toISOString() : null, format: f.format, videoUrl: f.videoUrl || null, perChannel, collaborators: f.collaborators, mentions: f.mentions, firstComment: f.firstComment || null };
      try {
        const saved = f.id ? await API.patch(`/posts/scheduled/${f.id}`, body) : await API.post("/posts/scheduled", body);
        ps.options = [];
        toast(saved.status === "PUBLISHED" ? "Posted on every page." : saved.status === "SCHEDULED" ? `Scheduled for ${dateOf(saved.scheduledAt)}, ${timeOf(saved.scheduledAt)}.` : saved.status === "DRAFT" ? "Draft saved." : "Some pages did not take the post. Open it to see why.");
        const d = new Date(saved.publishedAt || saved.scheduledAt || Date.now());
        location.hash = `#/posts?m=${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}${saved.status === "PUBLISHED" || saved.status === "SCHEDULED" ? "" : `&id=${saved.id}`}`;
      } catch (err) { btn.disabled = false; btn.removeAttribute("aria-busy"); fail(err); }
    });
    $("[data-retry]")?.addEventListener("click", async () => { try { const p = await API.post(`/posts/scheduled/${f.id}/publish`, {}); toast(p.status === "PUBLISHED" ? "Posted everywhere now." : "Still failing on some pages."); SCREENS.posts(U().parse()); } catch (e) { fail(e); } });
    $("[data-dup]")?.addEventListener("click", async () => { try { const p = await API.post(`/posts/scheduled/${f.id}/duplicate`, {}); toast("Copied as a new draft."); location.hash = `#/posts?id=${p.id}`; } catch (e) { fail(e); } });
    $("[data-del]")?.addEventListener("click", async () => {
      if (!confirm(f.publishedAt ? "Remove this post from the planner? It stays on your pages." : "Delete this post?")) return;
      try { await API.del(`/posts/scheduled/${f.id}`); toast("Removed."); location.hash = "#/posts"; } catch (e) { fail(e); }
    });
  }

  /* =====================================================================
     AUTOMATION: rules (when → if → then), templates, test bench, activity
     ===================================================================== */
  const TRIG = {
    message: { label: "A message arrives", short: "Message", help: "Checks every customer message for words you choose.", group: "Messages" },
    new_conversation: { label: "A new customer writes", short: "New customer", help: "Runs once, on someone's very first message.", group: "Messages" },
    outside_hours: { label: "A message comes after hours", short: "After hours", help: "Runs when the shop is closed, at most once every few hours per chat.", group: "Messages" },
    comment: { label: "Someone comments on a post", short: "Comment", help: "Checks comments on your Facebook and Instagram posts.", group: "Comments" },
    order_status: { label: "An order changes status", short: "Order", help: "Messages the customer in their chat when the order moves.", group: "Orders" },
  };
  const ACT = {
    reply: { label: "Send a message", text: true, for: ["message", "new_conversation", "outside_hours", "order_status"] },
    comment_reply: { label: "Reply under the comment", text: true, for: ["comment"] },
    private_reply: { label: "Send them a private message", text: true, for: ["comment"] },
    hide_comment: { label: "Hide the comment", for: ["comment"] },
    tag: { label: "Add a tag to the chat", tag: true, for: ["message", "new_conversation", "outside_hours", "order_status"] },
    handoff: { label: "Hand to a person (AI stops)", text: "optional", for: ["message", "new_conversation", "outside_hours", "order_status"] },
    pause_ai: { label: "Pause the AI in this chat", for: ["message", "new_conversation", "outside_hours"] },
    lead: { label: "Add to Leads", for: ["message", "new_conversation", "comment"] },
    notify: { label: "Notify the team", text: "optional", for: ["message", "new_conversation", "outside_hours", "comment", "order_status"] },
  };
  const STATUS_LABEL = { PENDING: "Received", CONFIRMED: "Confirmed", PICKUP_BOOKED: "Booked with courier", IN_TRANSIT: "On the way", DELIVERED: "Delivered", RETURNED: "Returned", CANCELLED: "Cancelled" };
  // Rules run on chats and comments: the platforms that have them, from the backend's list.
  const chLabels = (trigger) => (window.DATA.platforms || []).filter((p) => (trigger === "comment" ? p.comments : p.chat)).map((p) => [p.type, p.type === "MESSENGER" ? "Messenger" : p.label]);
  const au = { rules: [], meta: null, runs: [], edit: null, test: null, testInput: { trigger: "message", text: "dam koto?", status: "PICKUP_BOOKED", isNew: false } };

  SCREENS.automation = async (r) => {
    if (!au.meta) loading("Loading automation");
    try { [au.rules, au.meta, au.runs] = await Promise.all([API.get("/automation/rules"), API.get("/automation/meta"), API.get("/automation/runs?limit=40")]); }
    catch (e) { fail(e); return; }
    if (stale("automation")) return;
    const id = r.id;
    if (id === "new") { if (!au.edit || au.edit.id) au.edit = blankRule(r.q.get("trigger") || "message"); }
    else if (id) { const x = au.rules.find((y) => y.id === id); au.edit = x ? JSON.parse(JSON.stringify(x)) : null; }
    else au.edit = null;
    drawAutomation();
  };
  live.automation = (run) => {
    if (U().parse().mod !== "automation") return;
    au.runs.unshift({ ...run, at: run.createdAt });
    const rule = au.rules.find((x) => x.id === run.ruleId); if (rule && run.ok) { rule.runCount++; rule.lastRunAt = run.createdAt; }
    const box = $("#au-activity"); if (box) box.innerHTML = activityHtml();
  };

  const blankRule = (trigger) => ({ id: null, name: "", trigger, match: "any", keywords: [], channels: [], config: trigger === "order_status" ? { statuses: ["PICKUP_BOOKED"] } : trigger === "outside_hours" ? { days: [0, 1, 2, 3, 4, 5, 6], from: "10:00", to: "22:00", cooldownHours: 12 } : {}, actions: [{ type: trigger === "comment" ? "comment_reply" : "reply", text: "" }], stopAi: trigger !== "new_conversation" && trigger !== "outside_hours", enabled: true });

  function summary(r) {
    const c = r.config || {};
    const when = r.trigger === "order_status" ? `order becomes ${(c.statuses || []).map((s) => STATUS_LABEL[s] || s).join(" or ").toLowerCase() || "…"}`
      : r.trigger === "outside_hours" ? `message outside ${c.from || "10:00"}–${c.to || "22:00"}`
      : r.trigger === "new_conversation" ? "first message from a new customer"
      : r.keywords.length ? `${r.trigger === "comment" ? "comment" : "message"} ${r.match === "exact" ? "is exactly" : r.match === "all" ? "has all of" : "mentions"} ${r.keywords.slice(0, 4).map((k) => `“${esc(k)}”`).join(", ")}${r.keywords.length > 4 ? "…" : ""}`
      : `every ${r.trigger === "comment" ? "comment" : "message"}`;
    const then = r.actions.map((a) => (ACT[a.type] || { label: a.type }).label.toLowerCase().replace(" (ai stops)", "")).join(", ");
    return `When ${when} → ${then}`;
  }

  function drawAutomation() {
    const groups = ["Messages", "Comments", "Orders"];
    const on = au.rules.filter((r) => r.enabled).length;
    main().innerHTML = `<div class="page">
      ${head("Automation", "Rules that answer, tag and hand chats over on their own, before the AI and without using AI credits.", `<a class="btn btn--sm" href="#/automation/new">${icon("i-plus", 16)}New rule</a>`)}
      <dl class="kpis"><div><dt>Rules on</dt><dd class="fig">${on} <small class="muted">of ${au.rules.length}</small></dd></div><div><dt>Ran in the last 7 days</dt><dd class="fig">${num(au.meta.runs7d)}</dd></div><div><dt>Could not run</dt><dd class="fig">${au.meta.failed7d ? `<span class="warn">${au.meta.failed7d}</span>` : 0}</dd></div><div><dt>Business timezone</dt><dd>${esc(au.meta.timezone)}</dd></div></dl>
      <div class="orders">
        <div class="au-main">
          ${groups.map((g) => {
            const list = au.rules.filter((r) => TRIG[r.trigger] && TRIG[r.trigger].group === g);
            return `<section class="au-group"><div class="section-head"><h2 class="h-sm">${g}</h2><a class="btn btn--plain btn--sm" href="#/automation/new?trigger=${g === "Comments" ? "comment" : g === "Orders" ? "order_status" : "message"}">${icon("i-plus", 14)}Add</a></div>
              ${list.length ? `<ol class="rules-list">${list.map((r) => `<li class="rule ${r.enabled ? "" : "is-off"} ${au.edit && au.edit.id === r.id ? "is-sel" : ""}">
                <label class="switch" title="${r.enabled ? "On" : "Off"}"><input type="checkbox" data-toggle="${r.id}" ${r.enabled ? "checked" : ""} aria-label="${esc(r.name)} on or off"><span class="switch__track"></span></label>
                <a class="rule__body" href="#/automation/${r.id}"><strong>${esc(r.name)}</strong><span class="rule__sum">${summary(r)}</span></a>
                <span class="rule__runs"><span class="fig">${num(r.runCount)}</span> runs<br><span class="muted">${ago(r.lastRunAt)}</span></span>
                <span class="rule__order"><button class="icon-btn" type="button" data-mv="${r.id}" data-d="-1" aria-label="Check earlier">${icon("i-up", 14)}</button><button class="icon-btn" type="button" data-mv="${r.id}" data-d="1" aria-label="Check later">${icon("i-down", 14)}</button></span>
              </li>`).join("")}</ol>` : `<p class="muted au-empty">No ${g.toLowerCase()} rules yet.</p>`}</section>`;
          }).join("")}
          <section><div class="section-head"><h2 class="h-sm">Ready-made rules</h2></div><div class="tpls">${au.meta.templates.map((t) => `<button class="tpl" type="button" data-tpl="${t.key}"><span class="tpl__trig">${esc((TRIG[t.rule.trigger] || {}).short || t.rule.trigger)}</span><strong>${esc(t.name)}</strong><span>${esc(t.description)}</span><span class="tpl__add">${icon("i-plus", 12)}Add</span></button>`).join("")}</div></section>
        </div>
        <aside class="desk-panel au-side" aria-label="${au.edit ? "Rule editor" : "Test and activity"}">${au.edit ? editorHtml() : benchHtml()}</aside>
      </div></div>`;
    bindAutomation();
  }

  function editorHtml() {
    const r = au.edit, c = r.config || {};
    const allowed = Object.entries(ACT).filter(([, a]) => a.for.includes(r.trigger));
    const kw = r.trigger === "message" || r.trigger === "comment";
    return `<div class="panel-head"><div><span class="muted">${r.id ? "Edit rule" : "New rule"}</span><h2>${esc(r.name || "Untitled rule")}</h2></div><a class="btn btn--plain btn--sm" href="#/automation">Close</a></div>
      <form class="block-form rule-form" id="rule-form" novalidate>
        <div class="field"><label for="ru-name">Name</label><input id="ru-name" class="input" required maxlength="80" value="${esc(r.name)}" placeholder="Price question"></div>
        <div class="step"><span class="step__n">1</span><div class="step__body"><h3>When</h3>
          <div class="trig-pick">${Object.entries(TRIG).map(([k, t]) => `<label class="trig ${r.trigger === k ? "is-on" : ""}"><input type="radio" name="trig" value="${k}" ${r.trigger === k ? "checked" : ""}><strong>${t.label}</strong><span>${t.help}</span></label>`).join("")}</div>
          ${r.trigger === "order_status" ? `<div class="field"><span class="field__label">Order becomes</span><div class="checks-row">${au.meta.statuses.map((s) => `<label class="check"><input type="checkbox" name="st" value="${s}" ${(c.statuses || []).includes(s) ? "checked" : ""}>${STATUS_LABEL[s]}</label>`).join("")}</div></div>` : ""}
          ${r.trigger === "outside_hours" ? `<div class="field"><span class="field__label">Open on</span><div class="checks-row">${[6, 0, 1, 2, 3, 4, 5].map((d) => `<label class="check"><input type="checkbox" name="day" value="${d}" ${(c.days || [0, 1, 2, 3, 4, 5, 6]).includes(d) ? "checked" : ""}>${DAYS[d]}</label>`).join("")}</div></div>
            <div class="three"><div class="field"><label for="ru-from">Opens</label><input id="ru-from" class="input" type="time" value="${esc(c.from || "10:00")}"></div><div class="field"><label for="ru-to">Closes</label><input id="ru-to" class="input" type="time" value="${esc(c.to || "22:00")}"></div><div class="field"><label for="ru-cool">Repeat after (h)</label><input id="ru-cool" class="input fig" type="number" min="1" max="72" value="${esc(c.cooldownHours ?? 12)}"></div></div>` : ""}
          ${r.trigger !== "order_status" ? `<div class="field"><span class="field__label">On</span><div class="checks-row">${chLabels(r.trigger).map(([k, l]) => `<label class="check"><input type="checkbox" name="chan" value="${k}" ${r.channels.includes(k) ? "checked" : ""}>${l}</label>`).join("")}</div><span class="field__help">Tick none for every channel.</span></div>` : ""}
        </div></div>
        ${kw ? `<div class="step"><span class="step__n">2</span><div class="step__body"><h3>If it ${r.trigger === "comment" ? "says" : "says"}</h3>
          <div class="field"><label for="ru-kw">Words or phrases</label><input id="ru-kw" class="input" value="${esc(r.keywords.join(", "))}" placeholder="price, dam, koto, দাম"><span class="field__help">Separate with commas. Bangla, Banglish and English all work. Empty = ${r.trigger === "comment" ? "every comment" : "every message"}.</span></div>
          <fieldset class="groove"><legend>Match</legend>${[["any", "Any word"], ["all", "All words"], ["exact", "Exactly"]].map(([k, l]) => `<input type="radio" name="match" id="m-${k}" value="${k}" ${r.match === k ? "checked" : ""}><label for="m-${k}">${l}</label>`).join("")}</fieldset>
        </div></div>` : ""}
        <div class="step"><span class="step__n">${kw ? 3 : 2}</span><div class="step__body"><h3>Then</h3>
          <ol class="acts">${r.actions.map((a, i) => { const def = ACT[a.type] || {}; return `<li class="act">
            <select class="select" data-at="${i}" aria-label="Action">${allowed.map(([k, x]) => `<option value="${k}" ${a.type === k ? "selected" : ""}>${x.label}</option>`).join("")}${allowed.some(([k]) => k === a.type) ? "" : `<option selected value="${a.type}">${a.type}</option>`}</select>
            ${def.text ? `<textarea class="textarea" data-ax="${i}" rows="${def.text === "optional" ? 1 : 3}" placeholder="${def.text === "optional" ? "Note (optional)" : "Hi {first_name}! …"}">${esc(a.text || "")}</textarea>` : ""}
            ${def.tag ? `<input class="input" data-ag="${i}" value="${esc(a.tag || "")}" placeholder="tag name">` : ""}
            ${r.actions.length > 1 ? `<button class="icon-btn" type="button" data-arm="${i}" aria-label="Remove action">${icon("i-trash", 14)}</button>` : ""}</li>`; }).join("")}</ol>
          <button class="btn btn--plain btn--sm" type="button" data-aadd ${r.actions.length >= 6 ? "disabled" : ""}>${icon("i-plus", 14)}Add an action</button>
          <div class="vars"><span class="muted">Insert:</span>${au.meta.variables.filter((v) => r.trigger === "order_status" || !["order", "total", "due", "courier", "tracking", "status"].includes(v.key)).map((v) => `<button class="chip" type="button" data-var="${v.key}" title="${esc(v.label)}">{${v.key}}</button>`).join("")}</div>
          ${r.trigger.match(/message|new_conversation|outside_hours|comment/) ? `<label class="check"><input type="checkbox" id="ru-stop" ${r.stopAi ? "checked" : ""}>The AI does not also answer when this runs</label>` : ""}
        </div></div>
        <div class="page__actions"><button class="btn btn--sm" type="submit" data-save>${r.id ? "Save rule" : "Create rule"}</button>${r.id ? `<button class="btn btn--plain btn--sm" type="button" data-try>Test it</button><button class="btn btn--plain btn--sm danger" type="button" data-rdel>${icon("i-trash", 14)}Delete</button>` : ""}</div>
      </form>
      ${r.id ? `<div class="side-block"><h3 class="h-xs">This rule ran</h3><ul class="mini-list">${au.runs.filter((x) => x.ruleId === r.id).slice(0, 6).map((x) => `<li class="${x.ok ? "" : "warn"}">${esc(x.subject)}<span class="muted">${ago(x.at)}</span></li>`).join("") || `<li class="muted">Not yet.</li>`}</ul></div>` : ""}`;
  }

  function benchHtml() {
    const t = au.testInput;
    return `<div class="side-block"><h2 class="h-sm">${icon("i-bolt", 16)} Try your rules</h2><p class="muted">Type what a customer might write and see which rules would answer. Nothing is sent.</p>
        <form class="block-form" id="bench">
          <div class="two"><div class="field"><label for="tb-trig">When</label><select id="tb-trig" class="select">${Object.entries(TRIG).map(([k, x]) => `<option value="${k}" ${t.trigger === k ? "selected" : ""}>${x.short}</option>`).join("")}</select></div>
          ${t.trigger === "order_status" ? `<div class="field"><label for="tb-st">Becomes</label><select id="tb-st" class="select">${au.meta.statuses.map((s) => `<option value="${s}" ${t.status === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}</select></div>` : `<div class="field"><label for="tb-time">At</label><select id="tb-time" class="select"><option value="">Now</option><option value="night">2 am tonight</option></select></div>`}</div>
          ${t.trigger === "order_status" ? "" : `<div class="field"><label for="tb-text">${t.trigger === "comment" ? "Comment" : "Message"}</label><input id="tb-text" class="input" value="${esc(t.text)}"></div>`}
          ${t.trigger === "message" ? `<label class="check"><input type="checkbox" id="tb-new" ${t.isNew ? "checked" : ""}>First message from this customer</label>` : ""}
          <button class="btn btn--quiet btn--sm" type="submit">Test</button>
        </form>
        <div id="bench-out" aria-live="polite">${au.test ? benchResult() : ""}</div></div>
      <div class="side-block"><div class="section-head"><h2 class="h-sm">Activity</h2><span class="muted">live</span></div><div id="au-activity">${activityHtml()}</div></div>`;
  }
  const benchResult = () => {
    const res = au.test;
    if (!res.fired.length) return `<p class="bench-none">No rule runs. ${au.testInput.trigger === "message" || au.testInput.trigger === "comment" ? "The AI answers this one." : ""}</p>`;
    return `<ol class="bench-list">${res.fired.map((f) => `<li><strong>${esc(f.name)}</strong><span class="muted">${esc(f.why)}</span><ul>${f.actions.map((a) => `<li>${esc((ACT[a.type] || { label: a.type }).label)}${a.text ? `: <q>${esc(a.text)}</q>` : ""}${a.tag ? `: ${esc(a.tag)}` : ""}</li>`).join("")}</ul></li>`).join("")}</ol>
      ${au.testInput.trigger === "message" ? `<p class="muted">${res.aiAnswers ? "The AI also answers." : "The AI stays quiet."}</p>` : ""}`;
  };
  const activityHtml = () => au.runs.length ? `<ul class="activity">${au.runs.slice(0, 25).map((x) => `<li class="${x.ok ? "" : "is-bad"}"><span class="activity__dot"></span><div><strong>${esc(x.ruleName)}</strong> <span class="muted">${ago(x.at)}</span><br><span>${esc(x.subject)}</span>${x.detail ? `<br><span class="muted">${esc(x.detail)}</span>` : ""}
      ${x.conversationId ? ` <a href="#/messages/${x.conversationId}">chat</a>` : ""}</div></li>`).join("")}</ul>` : `<p class="muted">When rules run, each one shows up here.</p>`;

  function readRule() {
    const r = au.edit;
    r.name = $("#ru-name").value.trim();
    const kw = $("#ru-kw"); if (kw) r.keywords = kw.value.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
    const m = $('input[name="match"]:checked'); if (m) r.match = m.value;
    r.channels = $$('input[name="chan"]:checked').map((x) => x.value);
    if (r.trigger === "order_status") r.config = { ...r.config, statuses: $$('input[name="st"]:checked').map((x) => x.value) };
    if (r.trigger === "outside_hours") r.config = { days: $$('input[name="day"]:checked').map((x) => +x.value), from: $("#ru-from").value || "10:00", to: $("#ru-to").value || "22:00", cooldownHours: Number($("#ru-cool").value) || 12 };
    $$("[data-at]").forEach((s) => { const i = +s.dataset.at; r.actions[i].type = s.value; });
    $$("[data-ax]").forEach((t) => { r.actions[+t.dataset.ax].text = t.value; });
    $$("[data-ag]").forEach((t) => { r.actions[+t.dataset.ag].tag = t.value.trim(); });
    const st = $("#ru-stop"); if (st) r.stopAi = st.checked;
  }

  function bindAutomation() {
    $$("[data-toggle]").forEach((x) => x.addEventListener("change", async () => {
      try { await API.patch(`/automation/rules/${x.dataset.toggle}`, { enabled: x.checked }); const r = au.rules.find((y) => y.id === x.dataset.toggle); r.enabled = x.checked; x.closest(".rule").classList.toggle("is-off", !x.checked); toast(`${r.name} is ${x.checked ? "on" : "off"}.`); }
      catch (e) { x.checked = !x.checked; fail(e); }
    }));
    $$("[data-mv]").forEach((b) => b.addEventListener("click", async () => {
      const list = [...au.rules]; const i = list.findIndex((r) => r.id === b.dataset.mv);
      // Move within the same group so the order on screen matches the order rules are checked.
      const g = TRIG[list[i].trigger].group; let j = i + +b.dataset.d;
      while (j >= 0 && j < list.length && TRIG[list[j].trigger].group !== g) j += +b.dataset.d;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      try { await API.post("/automation/rules/reorder", { ids: list.map((r) => r.id) }); au.rules = list; drawAutomation(); } catch (e) { fail(e); }
    }));
    $$("[data-tpl]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { const r = await API.post("/automation/rules/from-template", { key: b.dataset.tpl }); toast(`${r.name} added. Check the words, then it's ready.`); location.hash = `#/automation/${r.id}`; }
      catch (e) { b.disabled = false; fail(e); }
    }));
    const bench = $("#bench");
    if (bench) {
      $("#tb-trig").addEventListener("change", (e) => { au.testInput.trigger = e.target.value; au.test = null; drawAutomation(); });
      bench.addEventListener("submit", async (e) => {
        e.preventDefault();
        const t = au.testInput;
        t.text = $("#tb-text") ? $("#tb-text").value : t.text;
        t.status = $("#tb-st") ? $("#tb-st").value : t.status;
        t.isNew = $("#tb-new") ? $("#tb-new").checked : false;
        const night = $("#tb-time") && $("#tb-time").value === "night";
        let at; if (night) { at = new Date(); at.setDate(at.getDate() + 1); at.setHours(2, 0, 0, 0); }
        try { au.test = await API.post("/automation/test", { trigger: t.trigger, text: t.text, status: t.trigger === "order_status" ? t.status : undefined, isNew: t.isNew, at: at ? at.toISOString() : undefined }); $("#bench-out").innerHTML = benchResult(); }
        catch (err) { fail(err); }
      });
    }
    const form = $("#rule-form"); if (!form) return;
    const r = au.edit;
    let lastText = null;
    form.addEventListener("focusin", (e) => { if (e.target.matches("[data-ax]")) lastText = e.target; });
    $$('input[name="trig"]').forEach((x) => x.addEventListener("change", () => {
      readRule();
      const fresh = blankRule(x.value);
      r.trigger = x.value; r.config = fresh.config; r.stopAi = fresh.stopAi;
      r.actions = r.actions.filter((a) => ACT[a.type] && ACT[a.type].for.includes(x.value));
      if (!r.actions.length) r.actions = fresh.actions;
      drawAutomation();
    }));
    $$("[data-at]").forEach((s) => s.addEventListener("change", () => { readRule(); drawAutomation(); }));
    $("[data-aadd]").addEventListener("click", () => { readRule(); const first = Object.entries(ACT).find(([k, a]) => a.for.includes(r.trigger) && !r.actions.some((x) => x.type === k)); r.actions.push({ type: first ? first[0] : "notify", text: "" }); drawAutomation(); });
    $$("[data-arm]").forEach((b) => b.addEventListener("click", () => { readRule(); r.actions.splice(+b.dataset.arm, 1); drawAutomation(); }));
    $$("[data-var]").forEach((b) => b.addEventListener("click", () => {
      const t = lastText || $("[data-ax]"); if (!t) return;
      const v = `{${b.dataset.var}}`, s = t.selectionStart ?? t.value.length;
      t.value = t.value.slice(0, s) + v + t.value.slice(t.selectionEnd ?? s); t.focus(); t.setSelectionRange(s + v.length, s + v.length);
    }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); readRule();
      if (!r.name) { toast("Give the rule a name."); $("#ru-name").focus(); return; }
      const body = { name: r.name, trigger: r.trigger, match: r.match, keywords: r.keywords, channels: r.channels, config: r.config, actions: r.actions.map((a) => ({ type: a.type, ...(a.text ? { text: a.text } : {}), ...(a.tag ? { tag: a.tag } : {}) })), stopAi: r.stopAi, enabled: r.enabled };
      const btn = $("[data-save]"); btn.disabled = true;
      try { const saved = r.id ? await API.patch(`/automation/rules/${r.id}`, body) : await API.post("/automation/rules", body); toast(r.id ? "Rule saved." : "Rule created and on."); au.edit = null; location.hash = `#/automation/${saved.id}`; SCREENS.automation(U().parse()); }
      catch (err) { btn.disabled = false; fail(err); }
    });
    $("[data-rdel]")?.addEventListener("click", async () => { if (!confirm(`Delete the rule “${r.name}”?`)) return; try { await API.del(`/automation/rules/${r.id}`); toast("Rule deleted."); location.hash = "#/automation"; } catch (e) { fail(e); } });
    $("[data-try]")?.addEventListener("click", () => {
      au.testInput = { ...au.testInput, trigger: r.trigger === "new_conversation" || r.trigger === "outside_hours" ? "message" : r.trigger, text: r.keywords[0] || au.testInput.text, status: (r.config.statuses || [])[0] || au.testInput.status, isNew: r.trigger === "new_conversation" };
      au.test = null; location.hash = "#/automation";
    });
  }
})();
