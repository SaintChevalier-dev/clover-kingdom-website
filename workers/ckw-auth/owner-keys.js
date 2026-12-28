// The owner keys: Saint Chevalier's Discord, email and GitHub door keys. One list, shared by index.js, billing.js and
// revoke-state.js (no imports here, so there is no import cycle).
export const OWNER_DISCORD_ID = "284731104999768067";
export const OWNER_EMAIL_ID = "em:P5JDpfDYudLT3VwMQmM5ViotuE8P9lFAOWBugth7sV0";
export const OWNER_GITHUB_ID = "gh:223178989";
export const isOwnerKey = (k) => k === OWNER_DISCORD_ID || k === OWNER_EMAIL_ID || k === OWNER_GITHUB_ID;
