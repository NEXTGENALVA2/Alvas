/* Dakghor website chat widget. Embed: <script src="https://api.example.com/widget.js" data-key="wk_..." async></script> */
(function () {
  var s = document.currentScript, key = s && s.getAttribute("data-key");
  if (!key) return;
  var api = new URL(s.src).origin + "/api/v1";
  var store = "dakghor_" + key, token = localStorage.getItem(store), last = null, open = false, timer;

  function req(method, path, body) {
    return fetch(api + path, { method: method, headers: Object.assign({ "content-type": "application/json" }, token ? { authorization: "Bearer " + token } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json(); });
  }
  function ensureSession() {
    if (token) return Promise.resolve();
    return req("POST", "/widget/session", { key: key }).then(function (d) { token = d.token; localStorage.setItem(store, token); });
  }

  req("GET", "/widget/config/" + key).then(function (cfg) {
    var root = document.createElement("div");
    root.innerHTML =
      '<style>.dk-b{position:fixed;bottom:20px;' + cfg.position + ':20px;width:56px;height:56px;border-radius:50%;border:0;background:' + cfg.color + ';color:#fff;font-size:24px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.2);z-index:99998}' +
      '.dk-p{position:fixed;bottom:88px;' + cfg.position + ':20px;width:340px;max-width:calc(100vw - 40px);height:460px;background:#fff;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.2);display:none;flex-direction:column;overflow:hidden;z-index:99999;font:14px system-ui,sans-serif}' +
      '.dk-h{background:' + cfg.color + ';color:#fff;padding:12px 14px;font-weight:600}.dk-m{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#faf7f2}' +
      '.dk-x{max-width:80%;padding:8px 11px;border-radius:12px;line-height:1.4;white-space:pre-wrap}.dk-v{align-self:flex-end;background:' + cfg.color + ';color:#fff}.dk-s{align-self:flex-start;background:#fff;border:1px solid #eee}' +
      '.dk-f{display:flex;border-top:1px solid #eee}.dk-f input{flex:1;border:0;padding:12px;font:inherit;outline:none}.dk-f button{border:0;background:none;color:' + cfg.color + ';font-weight:600;padding:0 14px;cursor:pointer}</style>' +
      '<button class="dk-b" aria-label="Chat with us">💬</button><div class="dk-p" role="dialog" aria-label="Chat"><div class="dk-h"></div><div class="dk-m" aria-live="polite"></div><form class="dk-f"><input placeholder="Write a message" aria-label="Message"><button>Send</button></form></div>';
    document.body.appendChild(root);
    var panel = root.querySelector(".dk-p"), list = root.querySelector(".dk-m"), input = root.querySelector("input");
    root.querySelector(".dk-h").textContent = cfg.name;
    function add(from, text) { var d = document.createElement("div"); d.className = "dk-x " + (from === "visitor" ? "dk-v" : "dk-s"); d.textContent = text; list.appendChild(d); list.scrollTop = list.scrollHeight; }
    add("shop", cfg.greeting);
    function poll() {
      if (!token) return;
      req("GET", "/widget/messages" + (last ? "?after=" + encodeURIComponent(last) : "")).then(function (d) {
        (d.items || []).forEach(function (m) { if (m.from === "shop") add("shop", m.text); last = m.at; });
      });
    }
    root.querySelector(".dk-b").onclick = function () {
      open = !open; panel.style.display = open ? "flex" : "none";
      clearInterval(timer); if (open) { poll(); timer = setInterval(poll, 3000); input.focus(); }
    };
    root.querySelector("form").onsubmit = function (e) {
      e.preventDefault(); var text = input.value.trim(); if (!text) return;
      input.value = ""; add("visitor", text);
      ensureSession().then(function () {
        if (!last) last = new Date(Date.now() - 1000).toISOString();
        return req("POST", "/widget/messages", { text: text, page: location.pathname });
      });
    };
  });
})();
