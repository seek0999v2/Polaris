// polaris-fortnite://open/<page>[%23arg] links: what a clicked notification opens. Anything else is ignored, and only
// a bare page name (optionally #something inside it) gets through, so a link can only ever choose a page to show.
const NAV_OK = /^[a-z]+(#[a-z0-9:_.,-]{1,80})?$/i;
function navFromLink(url, scheme) {
  const m = new RegExp(`^${scheme}://open/([^?\\s]*)`, 'i').exec(String(url || ''));
  if (!m) return null;
  let to = ''; try { to = decodeURIComponent(m[1]).replace(/\/+$/, ''); } catch { return null; }
  return NAV_OK.test(to) ? to : null;
}
const linkFor = (to, scheme) => `${scheme}://open/${encodeURIComponent(to)}`;
module.exports = { NAV_OK, navFromLink, linkFor };
