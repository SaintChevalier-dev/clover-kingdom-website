// Join screen wiring for the Solana USDC option (2026-12-31). The payment flow itself lives in
// base/solana-pay-client.js so any room can reuse it. Card checkout ("Join for $33/month") stays the fallback.
import { mountSolanaPay } from "./solana-pay-client.js";

const slot = document.getElementById("solana-pay-join");
if (slot) {
  mountSolanaPay(slot, {
    async onPaid() {
      try { if (typeof window.CKWRehydrateMe === "function") await window.CKWRehydrateMe(); } catch (_) {}
    },
  });
  // An active Member does not see the USDC option, same as "Join for $33/month".
  const joinBtn = document.getElementById("membership-join-btn");
  if (joinBtn) {
    const sync = () => { slot.hidden = joinBtn.hidden; };
    sync();
    new MutationObserver(sync).observe(joinBtn, { attributes: true, attributeFilter: ["hidden"] });
  }
}
