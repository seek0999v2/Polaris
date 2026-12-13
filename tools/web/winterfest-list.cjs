// Refreshes data/winterfest/list.json from Epic's fortnite-game content page (see src/main/winterfest-lib.cjs).
// Run before tools/web/build.cjs; if Epic doesn't answer, the committed copy stays as it is.
const fs = require('fs'), path = require('path');
const { fromFeed } = require('../../src/main/winterfest-lib.cjs');
const OUT = path.join(__dirname, '..', '..', 'data', 'winterfest', 'list.json');
(async () => {
  try {
    const r = await fetch('https://fortnitecontent-website-prod07.ol.epicgames.com/content/api/pages/fortnite-game', { headers: { 'User-Agent': 'polaris-site-build' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = fromFeed(await r.json());
    if (list.ids.length < 20) throw new Error('only ' + list.ids.length + ' items');
    fs.writeFileSync(OUT, JSON.stringify({ built: new Date().toISOString(), source: 'Epic fortnite-game content page, lockersearchablestringshotfix', ...list }) + '\n');
    console.log(`winterfest: ${list.ids.length} items from Epic`);
  } catch (e) { console.log('winterfest: kept the committed list (' + e.message + ')'); }
})();
