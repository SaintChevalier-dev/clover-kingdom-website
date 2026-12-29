/* One live Sage chat per person. Newer window takes over; this one can say "use here". */
(function (w) {
  var LEASE_URL = "https://ck-sage-live.cloverkingdom.workers.dev/lease";
  var SID_KEY = "ckw-guest-sid";
  var TOK_KEY = "ckw-sage-lease";
  var BEAT_MS = 20000;
  function uuid() {
    try { if (w.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
    return "v" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  function browserId() {
    try {
      var id = localStorage.getItem(SID_KEY);
      if (!id || id.length < 8) { id = uuid(); localStorage.setItem(SID_KEY, id); }
      return id;
    } catch (_) { return uuid(); }
  }
  var token = "";
  try { token = sessionStorage.getItem(TOK_KEY) || ""; } catch (_) {}
  function setToken(t) {
    token = t || "";
    try { if (token) sessionStorage.setItem(TOK_KEY, token); } catch (_) {}
  }
  var bar = null, beatTimer = 0, sessionId = "";
  function ensureBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "sage-elsewhere";
    bar.hidden = true;
    bar.setAttribute("role", "status");
    bar.style.cssText = "margin:8px 0 10px;padding:8px 10px;border:1px solid rgba(232,195,90,.45);background:rgba(12,16,28,.92);color:#f2efe6;font:15px/1.4 Georgia,serif;display:flex;gap:10px;align-items:center;flex-wrap:wrap;";
    var msg = document.createElement("span");
    msg.className = "sage-elsewhere-msg";
    msg.textContent = "Sage is open in another window.";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Use here";
    btn.style.cssText = "cursor:pointer;border:1px solid #e8c35a;background:transparent;color:#e8c35a;padding:4px 10px;font:inherit;";
    btn.addEventListener("click", function () { takeHere(); });
    bar.appendChild(msg);
    bar.appendChild(btn);
    var form = document.getElementById("sage-form") || document.getElementById("sage-scroll");
    if (form && form.parentNode) form.parentNode.insertBefore(bar, form);
    else (document.body || document.documentElement).appendChild(bar);
    return bar;
  }
  function showBar() { ensureBar().hidden = false; }
  function hideBar() { if (bar) bar.hidden = true; }
  function attach(body) {
    if (!body || typeof body !== "object") return body;
    body.browser = browserId();
    if (sessionId) body.session = body.session || sessionId;
    if (token) body.lease = token;
    return body;
  }
  function handle(data, status) {
    if (data && data.lease) setToken(data.lease);
    if (status === 409 || (data && data.error === "lease_elsewhere")) showBar();
    else if (data && (data.ok || data.live || data.reply) && status !== 409) hideBar();
  }
  async function postLease(take) {
    var headers = { "Content-Type": "application/json" };
    try {
      if (typeof w.CKWGetSagePass === "function") {
        var pass = await w.CKWGetSagePass();
        if (pass) headers.Authorization = "Bearer " + pass;
      }
    } catch (_) {}
    var body = attach({ take: !!take, page: (location.pathname.indexOf("/sage") === 0 ? "sage" : "base") });
    var r = await fetch(LEASE_URL, { method: "POST", headers: headers, body: JSON.stringify(body) });
    var data = await r.json().catch(function () { return null; });
    handle(data, r.status);
    return { status: r.status, data: data };
  }
  async function acquire(opts) {
    if (opts && opts.session) sessionId = opts.session;
    try { await postLease(!!(opts && opts.take)); } catch (_) {}
    if (!beatTimer) beatTimer = setInterval(function () { postLease(false).catch(function () {}); }, BEAT_MS);
  }
  async function takeHere() {
    await acquire({ take: true, session: sessionId });
    hideBar();
  }
  w.CKWSageLease = {
    browserId: browserId,
    token: function () { return token; },
    attach: attach,
    handle: handle,
    acquire: acquire,
    takeHere: takeHere,
    showBar: showBar,
    hideBar: hideBar
  };
})(window);
