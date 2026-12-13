// Winterfest: which cosmetics Epic files under Winterfest, and what the account did with this year's presents. Pure:
// no network, no files. The app reads Epic's content feed live; the website gets the same list built on GitHub
// (tools/web/build.cjs); both read it with this code.
//
// The list is Epic's own: the locker's "Searchable String" hotfix in the fortnite-game content page tags every item
// that should come up when a player searches their locker for "winterfest". That covers presents, quest rewards and
// shop items from every year, including this year's before they come out. Epic's cosmetics tags are patchier (only
// 2019's presents carry Cosmetics.Source.Winterfest.Presents), so this list is the source of truth.

// fortnite-game page JSON -> { ids: [cosmetic id, lower case], templates: [full template id] } of every Winterfest item
function fromFeed(page) {
  const list = page?.lockersearchablestringshotfix?.lockerDataRoot?.searchableStringHotfixes || [];
  const templates = [];
  for (const h of list) {
    const tagged = (h.stringActions || []).some((a) => /^winterfest$/i.test(String(a.string || '').trim()) && !/remove/i.test(a.action || ''));
    if (tagged && h.itemTemplateID && !templates.includes(h.itemTemplateID)) templates.push(h.itemTemplateID);
  }
  return { ids: templates.map((t) => String(t).split(':')[1]?.toLowerCase()).filter(Boolean), templates };
}

// The Winterfest a date belongs to: the one that starts that December (January counts toward the one before)
const winterOf = (iso) => { const d = new Date(iso); return d.getUTCMonth() < 6 ? d.getUTCFullYear() - 1 : d.getUTCFullYear(); };

// This year's presents, from the athena profile. Winterfest has used an AthenaRewardGraph item since 2019 (a lodge of
// presents opened with keys that unlock one a day); its attributes have changed shape over the years, so every field is
// optional and only what the profile actually says is reported.
function presents(athena, year) {
  const graphs = [];
  for (const it of Object.values(athena?.items || {})) {
    const tid = String(it.templateId || '');
    if (!/^AthenaRewardGraph:/i.test(tid) || !/winter|holiday|xmas/i.test(tid)) continue;
    const a = it.attributes || {};
    const keys = (a.reward_keys || [])[0] || {};
    graphs.push({
      id: tid.split(':')[1].toLowerCase(),
      opened: Array.isArray(a.reward_nodes_claimed) ? a.reward_nodes_claimed.length : null,
      keysUsed: typeof keys.unlock_keys_used === 'number' ? keys.unlock_keys_used : null,
      keysMax: typeof keys.static_key_max_count === 'number' ? keys.static_key_max_count : null,
      since: a.unlock_epoch || null,
    });
  }
  // the newest graph is this year's; one from an earlier Winterfest isn't
  graphs.sort((x, y) => String(y.since || '').localeCompare(String(x.since || '')));
  const g = graphs[0];
  if (!g || (g.since && winterOf(g.since) !== year)) return null;
  return g;
}

module.exports = { fromFeed, winterOf, presents };
