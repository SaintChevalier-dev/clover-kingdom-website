/* Webverse Phase 1 (2026-12-11): what the page shows from /api/me's paid + seat key fields.
   The auth worker decides (workers/ckw-auth/seat-key.js); this file only reads its answer. It never stores or sends a
   seat key and never opens a room by itself: rooms are reached only with Sage, room to room (base/base.js passage flow).
   Legacy: while the live worker does not send the seat key fields yet, a signed-in visitor keeps today's behaviour. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CKW_SEAT_KEY = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var NEXT_UNPAID = "The next room is through that door behind me, and it opens with membership. Talking with me and the round table stay free and open to everyone. Once your membership is active your seat key is issued to your account, and I'll walk you through.";
  var MEMBER_LABEL = "Member";
  var SI_LIMIT_LINE = "1 SI per Member login. Your seat key lets one SI operate with your login; rotating it replaces the old key, so the old SI is cut off.";
  var NEXT_REVOKED = "Your seat key was revoked, so the rooms beyond the passage are closed to this account. The round table and the public wall stay open, and I'm still here to talk.";
  function view(me) {
    var signedIn = !!(me && me.signedIn !== false && (me.signedIn || me.name));
    if (!signedIn) return { signedIn: false, legacy: false, paid: false, issued: false, revoked: false, operator: "none", memberRooms: false, privateCalendar: false, adaptiveBrainUpdates: false, seatedSiOperation: false, publicWall: true };
    var hasFields = !!(me.seatKey && typeof me.seatKey === "object" && me.capabilities && typeof me.capabilities === "object");
    if (!hasFields) return { signedIn: true, legacy: true, paid: false, issued: false, revoked: false, operator: "member", memberRooms: true, privateCalendar: false, adaptiveBrainUpdates: false, seatedSiOperation: false, publicWall: true };
    var c = me.capabilities, revoked = me.seatKey.revoked === true;
    var rooms = !revoked && c.memberRooms === true;
    return {
      signedIn: true, legacy: false, paid: me.paid === true, issued: me.seatKey.issued === true, revoked: revoked,
      operator: rooms && me.operator === "seated_si" ? "seated_si" : "member",
      memberRooms: rooms,
      privateCalendar: !revoked && c.privateCalendar === true,
      adaptiveBrainUpdates: !revoked && c.adaptiveBrainUpdates === true,
      seatedSiOperation: rooms && c.seatedSiOperation === true,
      publicWall: true
    };
  }
  function memberRooms(me) { return view(me).memberRooms; }
  /* "Member" on the website, nothing assumed beyond that (Discord keeps "Magic Knights" for now). */
  function memberLabel(me) { return me && me.mode === "member" && me.memberStatus === MEMBER_LABEL ? MEMBER_LABEL : null; }
  function heldLine(me) { var v = view(me); return v.revoked ? NEXT_REVOKED : NEXT_UNPAID; }
  return { view: view, memberRooms: memberRooms, heldLine: heldLine, memberLabel: memberLabel, NEXT_UNPAID: NEXT_UNPAID, NEXT_REVOKED: NEXT_REVOKED, MEMBER_LABEL: MEMBER_LABEL, SI_LIMIT_LINE: SI_LIMIT_LINE, SI_PER_MEMBER_LOGIN: 1 };
});
