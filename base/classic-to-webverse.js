/* 2026-12-23 (owner): the old classic website is deleted. /classic/ and /archive/classic/ keep only this tiny redirect page,
   which sends every old address (including old #/... routes) to the Webverse door at /. The query string is kept so a
   billing return (?billing=success&session_id=...) still reaches the membership screen. */
(function () {
  var q = location.search || "";
  var dest = "/" + q;
  var a = document.getElementById("ckw-continue");
  if (a) a.setAttribute("href", dest);
  location.replace(dest);
})();
