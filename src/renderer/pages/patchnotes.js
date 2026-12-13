// Patch notes: every Polaris version and what changed, newest first, read from fortnite.polaris.fm (the site's build
// publishes them from each release). In the app the newest one says whether you have it, and updates in one click.
import { esc, toast } from '../app.js';
import { markdown } from '../lib/markdown.js';

const view = { open: null };
const mb = (b) => (b ? `${Math.round(b / 1048576)} MB` : '');
const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
// the first heading of a release is its headline
const headline = (notes) => (/^#{1,4} (.+)$/m.exec(notes || '') || [])[1] || '';

export async function renderPatchnotes(root) {
  const [list, version, rel] = await Promise.all([window.fc.release.history(), window.fc.version().catch(() => ''), window.fc.release.state().catch(() => null)]);
  if (!list?.length) throw new Error('No patch notes yet');
  const web = !!window.__web;
  const newest = list[0];
  if (!view.open) view.open = newest.version;
  const have = (v) => !web && v === version;
  const update = !web && rel?.latest?.newer && rel.latest.version === newest.version;

  root.innerHTML = `<div class="pn">
    <header class="pn-head">
      <div><h1>Patch notes</h1><p>Every Polaris version and what changed in it.</p></div>
      ${web ? `<a class="button pn-dl" href="#download">Download Polaris · ${esc(mb(newest.size))}</a>` : update ? `<button class="button pn-dl" id="pn-update">Update to ${esc(newest.version)} · ${esc(mb(newest.size))}</button>` : `<span class="pn-have">You have the latest, Polaris ${esc(version)}</span>`}
    </header>
    <div class="pn-list">${list.map((r, i) => `<article class="pn-rel ${i ? '' : 'newest'} ${view.open === r.version ? 'open' : ''}" data-v="${esc(r.version)}">
      <button class="pn-rel-h" aria-expanded="${view.open === r.version}">
        <span class="pn-ver">${esc(r.version)}</span>
        <span class="pn-rel-t"><b>${esc(headline(r.notes) || r.title || 'Polaris ' + r.version)}</b><em>${esc(day(r.published))}${r.size ? ` · ${esc(mb(r.size))}` : ''}</em></span>
        ${i === 0 ? '<span class="pn-tag new">Latest</span>' : ''}${have(r.version) ? '<span class="pn-tag">You have this</span>' : ''}
        <i class="pn-chev" aria-hidden="true"></i>
      </button>
      <div class="pn-body">${markdown(r.notes, { h: 3 })}</div>
    </article>`).join('')}</div>
  </div>`;
  root.querySelectorAll('.pn-rel-h').forEach((b) => b.onclick = () => {
    const a = b.closest('.pn-rel'), on = !a.classList.contains('open');
    a.classList.toggle('open', on); b.setAttribute('aria-expanded', String(on));
    view.open = on ? a.dataset.v : null;
  });
  const up = root.querySelector('#pn-update');
  if (up) up.onclick = () => window.fc.release.update().catch(() => toast('Could not start the update. Try again.'));
}
