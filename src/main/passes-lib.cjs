// Every pass on the account, from the athena profile: the passes running now (AthenaSeason items, with each reward
// claimed and when) and every pass from earlier seasons (past_season_passes; Battle Passes before that come from
// past_seasons, which Polaris already reads as the career). Pure, so it can be tested without Electron.
const idOf = (templateId) => String(templateId || '').split(':')[1]?.toLowerCase() || '';

function derivePasses(items, attrs) {
  const current = [];
  for (const it of items) {
    if (!/^AthenaSeason:/i.test(it.templateId || '')) continue;
    const a = it.attributes || {};
    const claimed = [];
    for (const o of a.purchased_offers || []) {
      const got = (o.lootResult || []).map((l) => idOf(l.itemType)).filter(Boolean);
      if (got.length) claimed.push({ at: o.purchaseDate || null, free: !!o.bIsFreePassReward, items: got });
    }
    current.push({ id: idOf(it.templateId), level: a.level ?? null, bought: !!a.purchased, complete: !!a.completed, claimed });
  }
  const past = (attrs.past_season_passes || []).map((x) => ({ id: idOf(x.seasonTemplateId), level: x.level ?? null, bought: !!x.purchased })).filter((x) => x.id);
  return { current, past };
}

module.exports = { derivePasses };
