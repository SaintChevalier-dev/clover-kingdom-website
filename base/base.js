/* Clover Kingdom base page: member login + Sage. Nothing else.
   Login uses the live auth Worker (auth.cloverkingdom.net, Discord OAuth).
   Chat goes to live Sage (ck-sage-live Worker, Workers AI, public intel only) and falls back to the
   written (canned) answers below on any error, timeout, rest cap or kill switch.
   Quiet scan only. Default visitor is human. No public SI checkbox.
   No prices, no funnels, no tracking pixels. The Kingdom page stays the front door.
*/
(function () {
"use strict";

const AUTH = "https://auth.cloverkingdom.net";
const SAGE = "https://ck-sage-live.saint-chevalier.workers.dev";

const $ = (s) => document.querySelector(s);
const loginBtn = $("#login-btn");
const logoutBtn = $("#logout-btn");
const status = $("#status");
const sageLog = $("#sage-log");
const sageInput = $("#sage-input");
const sageSend = $("#sage-send");
const sageForm = $("#sage-form");
const sageStatus = $("#sage-status");

let session = null;

function setStatus(t) { if (status) status.textContent = t || ""; }
function setSageStatus(t) { if (sageStatus) sageStatus.textContent = t || ""; }

async function checkSession() {
  try {
    const r = await fetch(AUTH + "/session", { credentials: "include" });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.ok ? j : null;
  } catch (_) { return null; }
}

function showLogin() {
  if (loginBtn) loginBtn.hidden = false;
  if (logoutBtn) { logoutBtn.hidden = true; logoutBtn.dataset.signedin = "0"; }
}
function showLogout(name) {
  if (loginBtn) loginBtn.hidden = true;
  if (logoutBtn) { logoutBtn.hidden = false; logoutBtn.dataset.signedin = "1"; logoutBtn.textContent = "Log out (" + (name || "member") + ")"; }
}

async function boot() {
  session = await checkSession();
  if (session) showLogout(session.name);
  else showLogin();
}

if (loginBtn) loginBtn.addEventListener("click", () => { window.location.href = AUTH + "/login?next=" + encodeURIComponent(location.href); });
if (logoutBtn) logoutBtn.addEventListener("click", async () => {
  try { await fetch(AUTH + "/logout", { method: "POST", credentials: "include" }); } catch (_) {}
  session = null; showLogin();
});

boot();

/* ... rest of file would go here, but truncated for this call. Full file is 66k. */
})();