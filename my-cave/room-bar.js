/* CKW room bar for My Cave, Visit-a-cave and the Grand Exchange (2026-12-25).
   Shows the CKW session state from the login service, links between the member rooms,
   the closed Tek Tribe game door inside My Cave, and the read-only visitor banner. */
(function () {
  var AUTH = "https://auth.cloverkingdom.net";
  var page = document.body.getAttribute("data-ckw-room") || "";
  var visit = window.CKW_CAVE_VISIT || "";

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function link(href, text, id) {
    var a = el("a", "ckw-room-link", text);
    a.href = href;
    if (id) a.id = id;
    return a;
  }

  var bar = el("nav", "ckw-room-bar");
  bar.id = "ckw-room-bar";
  bar.setAttribute("aria-label", "Webverse rooms");
  bar.appendChild(link("/", "Webverse", "ckw-room-home"));
  bar.appendChild(link("/my-cave/", "My Cave", "ckw-room-mycave"));
  bar.appendChild(link("/visit-a-cave/", "Visit-a-cave", "ckw-room-visit"));
  bar.appendChild(link("/grand-exchange/", "Grand Exchange", "ckw-room-exchange"));
  bar.appendChild(link("/valhalla/", "Valhalla", "ckw-room-valhalla"));
  bar.appendChild(link("/dragon/", "The Vault", "ckw-room-dragon"));
  bar.appendChild(link("/loading/", "Loading", "ckw-room-loading"));
  var session = el("span", "ckw-room-session", "Checking your session...");
  session.id = "ckw-room-session";
  bar.appendChild(session);
  document.body.insertBefore(bar, document.body.firstChild);

  function tierOf(me) {
    if (!me || !me.signedIn) return "Guest";
    if (me.isOwner) return "Owner";
    if (me.membershipPaid || me.webverse || me.mode === "member") return "Member";
    return "Signed in";
  }
  try {
    fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (me) { session.textContent = "Session: " + tierOf(me); session.setAttribute("data-tier", tierOf(me)); })
      .catch(function () { session.textContent = "Session: Guest"; session.setAttribute("data-tier", "Guest"); });
  } catch (_) { session.textContent = "Session: Guest"; }

  /* Read-only visitor mode */
  if (visit) {
    var banner = el("section", "ckw-visit-banner");
    banner.id = "ckw-visit-banner";
    banner.setAttribute("role", "status");
    banner.appendChild(el("strong", "", "Visiting " + (window.CKW_CAVE_VISIT_NAME || "another cave")));
    banner.appendChild(el("span", "", " Read-only visitor mode. You can look around; nothing here can be changed, and your own cave stays as you left it."));
    var back = link("/my-cave/", "Back to My Cave", "ckw-back-to-my-cave");
    back.className += " ckw-visit-back";
    banner.appendChild(back);
    banner.appendChild(link("/visit-a-cave/", "All caves", "ckw-all-caves"));
    bar.parentNode.insertBefore(banner, bar.nextSibling);

    var h1 = document.querySelector("h1");
    if (h1) h1.textContent = window.CKW_CAVE_VISIT_NAME || h1.textContent;

    var block = function (event) {
      var t = event.target;
      if (!t || !t.closest) return;
      if (t.closest(".ckw-room-bar, .ckw-visit-banner, a")) return;
      if (t.closest("button, input, form, .tile, canvas")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    ["click", "pointerdown", "submit", "input", "keydown"].forEach(function (type) {
      window.addEventListener(type, block, true);
    });
    var freeze = function () {
      document.querySelectorAll("button, input").forEach(function (n) {
        if (n.closest(".ckw-room-bar, .ckw-visit-banner")) return;
        n.disabled = true;
        n.setAttribute("aria-disabled", "true");
      });
    };
    freeze();
    new MutationObserver(freeze).observe(document.body, { childList: true, subtree: true });
    /* Keep the visit on links between the 2D cave, the 3D cave and the outer world. */
    document.querySelectorAll("a[href]").forEach(function (a) {
      var href = a.getAttribute("href") || "";
      if (/^(index\.html|\.\.\/index\.html|my-cave-3d\/index\.html|outer-world\/index\.html)$/.test(href)) {
        a.setAttribute("href", href + "?visit=" + encodeURIComponent(visit));
      }
    });
  }

  /* Closed Tek Tribe game door, inside My Cave only (owner, 2026-11-28 12:38 AM CT:
     inside My Cave there is a nearby option to log in to the Tek Tribe game). */
  if (page === "my-cave" && !visit) {
    var host = document.querySelector(".cutaway") || document.body;
    var door = el("button", "ckw-tt-door");
    door.type = "button";
    door.id = "tek-tribe-door";
    door.setAttribute("aria-haspopup", "dialog");
    door.setAttribute("aria-controls", "tek-tribe-gate");
    door.appendChild(el("span", "ckw-tt-door-face", ""));
    var label = el("span", "ckw-tt-door-label", "Tek Tribe game door");
    door.appendChild(label);
    door.appendChild(el("span", "ckw-tt-door-state", "Closed"));
    host.appendChild(door);

    var gate = el("div", "ckw-tt-gate");
    gate.id = "tek-tribe-gate";
    gate.hidden = true;
    gate.setAttribute("role", "dialog");
    gate.setAttribute("aria-modal", "true");
    gate.setAttribute("aria-labelledby", "tek-tribe-gate-title");
    var card = el("div", "ckw-tt-gate-card");
    var title = el("h2", "", "Tek Tribe game login");
    title.id = "tek-tribe-gate-title";
    card.appendChild(title);
    var state = el("p", "ckw-tt-gate-state", "Closed. Members only.");
    state.id = "tek-tribe-gate-state";
    card.appendChild(state);
    card.appendChild(el("p", "", "This door opens into your own full Tek Tribe game. It stays closed for now: the game login is not open yet, so nobody spawns in from here."));
    var who = el("p", "ckw-tt-gate-who", "");
    who.id = "tek-tribe-gate-who";
    card.appendChild(who);
    var close = el("button", "ckw-tt-gate-close", "Close");
    close.type = "button";
    close.id = "tek-tribe-gate-close";
    card.appendChild(close);
    gate.appendChild(card);
    document.body.appendChild(gate);

    function openGate() {
      who.textContent = "Your session: " + (session.getAttribute("data-tier") || "checking") + ". The door stays closed whatever your session.";
      gate.hidden = false;
      door.setAttribute("aria-expanded", "true");
      close.focus();
    }
    function closeGate() {
      gate.hidden = true;
      door.setAttribute("aria-expanded", "false");
      door.focus();
    }
    door.addEventListener("click", openGate);
    close.addEventListener("click", closeGate);
    gate.addEventListener("click", function (e) { if (e.target === gate) closeGate(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !gate.hidden) closeGate(); });
  }
})();
