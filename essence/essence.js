// Renders public-ess.json (ess-public-v2, locks-v1: supply and tiers only). No innerHTML: all text via textContent.
(function () {
  'use strict';
  function li(parent, text) { var el = document.createElement('li'); el.textContent = text; parent.appendChild(el); }
  function num(n) { return (typeof n === 'number' && isFinite(n)) ? n.toLocaleString('en-US') : '0'; }
  fetch('/essence/public-ess.json', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('http ' + r.status); return r.json();
  }).then(function (d) {
    var sp = d.supply || {}, c = d.counts || {};
    document.getElementById('ess-status').textContent = (sp.made || 0) === 0
      ? 'No ESS has been made yet. The first is made when the first outside sale is sealed.'
      : 'ESS is made one at a time, as sales and other money-path events are sealed.';
    var tot = document.getElementById('ess-totals');
    li(tot, 'ESS made so far: ' + num(sp.made));
    li(tot, 'ESS held now: ' + num(sp.held));
    li(tot, 'ESS redeemed for access or service: ' + num(sp.redeemed));
    li(tot, 'Power levels recorded: members ' + num(c.members_with_power) + ', archetypes ' + num(c.archetypes) + ', teks ' + num(c.teks) + ', items ' + num(c.items));
    var tiers = document.getElementById('ess-tiers');
    (d.tiers || []).forEach(function (x) {
      var range = x.max === null ? num(x.min) + '+' : num(x.min) + ' to ' + num(x.max);
      li(tiers, x.name + ' (power level ' + range + '): ' + num(x.members_at_tier) + ' members');
    });
    var opt = d.optin_members || [];
    if (opt.length) {
      document.getElementById('ess-optin-wrap').hidden = false;
      var ol = document.getElementById('ess-optin');
      opt.forEach(function (m) { li(ol, m.mk + ': power level ' + num(m.power) + ' (' + m.tier + ')'); });
    }
    document.getElementById('ess-foot').textContent = 'Updated ' + d.generated + '. Essence is an in-Kingdom count, not an investment.';
  }).catch(function () {
    document.getElementById('ess-status').textContent = 'Totals are not available right now.';
  });
})();
