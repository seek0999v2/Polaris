// Share studio: pick which image to make, wide or phone, everything or the highlights, tile size, names, your name,
// your own title and a colour theme. The card is drawn on this PC (main renders share.html offscreen) and only leaves it
// when you copy or save it.
//
// openShare({ title, choices, who })
//   choices: [{ key, label, group?, hint?, build: (size, opts) => payload }]. Builders return every item; the studio cuts
//   the highlights version itself, so "Show everything" works the same on every page.
import { esc, openModal, closeModal, toast } from '../app.js';

const DEFAULTS = { size: 'full', all: true, split: false, tiles: 'm', names: true, showName: true, theme: 'polaris' };
const THEMES = [['polaris', 'Polaris'], ['sunset', 'Sunset'], ['toxic', 'Toxic'], ['gold', 'Gold'], ['ice', 'Ice'], ['mono', 'Mono']];
const TILE = { s: 1.3, m: 1, l: 0.72 };
const LIMIT = { grid: 47, wall: 150, sprites: 40, rows: 18, sets: 24 };
const LIST = { grid: 'items', wall: 'items', sprites: 'sprites', rows: 'rows', sets: 'sets' };
const kindOf = (s) => s.type || 'grid';
// how much of each kind fits on one image of a split, by format and tile size, so every part reads easily
const PART = {
  full: { grid: { s: 70, m: 48, l: 30 }, wall: { s: 70, m: 48, l: 30 }, sprites: 10, rows: 12, sets: 9 },
  phone: { grid: { s: 54, m: 35, l: 20 }, wall: { s: 54, m: 35, l: 20 }, sprites: 5, rows: 7, sets: 4 },
};
const MAXPARTS = 30;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// width and columns so a wall of n tiles stays readable and under the image size limit
export function wallLayout(n) {
  if (n <= 24) return { width: 1200, cols: 6 };
  if (n <= 64) return { width: 1200, cols: 8 };
  if (n <= 150) return { width: 1200, cols: 10 };
  if (n <= 320) return { width: 1400, cols: 12 };
  if (n <= 640) return { width: 1600, cols: 14, scale: 1.75 };
  if (n <= 1200) return { width: 1800, cols: 18, scale: 1.5 };
  return { width: 2000, cols: 22, scale: 1.25 };
}

// The builder's payload, turned into what the options ask for.
export function finish(raw, o, who) {
  const p = JSON.parse(JSON.stringify(raw || {}));
  const phone = o.size === 'phone';
  let secs = (p.sections || []).filter(Boolean);
  p.theme = o.theme; p.nonames = !o.names;

  if (who && !o.showName) {
    const name = who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const strip = (t) => t == null ? t : String(t).replace(new RegExp('^' + name + "'s", ''), 'My').replace(new RegExp(name + "'s", 'g'), 'my').replace(new RegExp(name, 'g'), 'Me');
    p.title = strip(p.title); p.kicker = strip(p.kicker); p.subtitle = strip(p.subtitle); p.footer = '';
  }
  if (o.title && o.title.trim()) p.title = o.title.trim().slice(0, 80);

  // highlights: cut every list; the plain grids share one budget so a sectioned shop still reads top to bottom
  let capped = false;
  if (!o.all) {
    let budget = phone ? 30 : LIMIT.grid, dropped = 0;
    const kept = [];
    for (const s of secs) {
      const k = kindOf(s), key = LIST[k];
      if (!key || !Array.isArray(s[key])) { kept.push(s); continue; }
      s.count ??= s[key].length + (s.more || 0);
      const cap = k === 'grid' ? budget : (phone && s.phoneMax) ? s.phoneMax : LIMIT[k];
      if (k === 'grid' && cap <= 0) { dropped += s[key].length + (s.more || 0); capped = true; continue; }
      if (s[key].length > cap) { s.more = (s.more || 0) + s[key].length - cap; s[key] = s[key].slice(0, cap); capped = true; }
      if (k === 'grid') budget -= s[key].length;
      kept.push(s);
    }
    if (dropped) { const last = [...kept].reverse().find(s => kindOf(s) === 'grid'); if (last) last.more = (last.more || 0) + dropped; }
    secs = kept;
  }
  const tiles = (s) => ['grid', 'wall'].includes(kindOf(s)) ? (s.items?.length || 0) + (s.more ? 1 : 0) : 0;
  const total = secs.reduce((a, s) => a + tiles(s), 0);
  const parts = split(secs, phone ? PART.phone : PART.full, o.tiles);
  const hasTiles = secs.some(s => ['grid', 'wall', 'sets', 'sprites'].includes(kindOf(s)));
  if (!o.split || parts.length < 2) return { payloads: [layout(p, secs, o)], capped, tiles: total, hasTiles, canSplit: parts.length };
  const payloads = parts.map((ps, i) => {
    const q = JSON.parse(JSON.stringify(p));
    q.part = { i: i + 1, n: parts.length };
    if (i > 0) { q.stats = []; q.subtitle = null; q.lineup = null; q.progress = null; }
    return layout(q, ps, o);
  });
  return { payloads, capped, tiles: total, hasTiles, canSplit: parts.length };
}

// Cut the sections into images that each hold about one image's worth: long sections carry on to the next image, short
// ones stay whole, and the parts come out even so the last one is not a lonely three tiles.
function split(secs, cap, size) {
  const capOf = (s) => { const c = cap[kindOf(s)]; return typeof c === 'object' ? c[size] || c.m : c; };
  const listed = (s) => LIST[kindOf(s)] && Array.isArray(s[LIST[kindOf(s)]]) && capOf(s);
  const cost = secs.reduce((a, s) => a + (listed(s) ? s[LIST[kindOf(s)]].length / capOf(s) : 0.15), 0);
  const n = Math.min(MAXPARTS, Math.max(1, Math.ceil(cost - 0.08)));
  if (n < 2) return [secs];
  const room = cost / n + 1e-6;
  const parts = [[]]; let used = 0;
  const next = () => { parts.push([]); used = 0; };
  for (const s of secs) {
    if (!listed(s)) { if (used + 0.15 > room && parts[parts.length - 1].length) next(); parts[parts.length - 1].push(s); used += 0.15; continue; }
    const key = LIST[kindOf(s)], c = capOf(s), items = s[key], count = s.count ?? items.length + (s.more || 0);
    let at = 0;
    while (at < items.length) {
      let fit = Math.floor((room - used) * c + 1e-6);
      const left = items.length - at;
      // too little room for a useful piece of this section: start it on the next image
      if (fit < Math.min(left, Math.max(3, Math.round(c / 5))) && parts[parts.length - 1].length && parts.length < n) { next(); continue; }
      if (parts.length >= n) fit = left;
      const take = Math.max(1, Math.min(left, fit));
      const piece = { ...s, [key]: items.slice(at, at + take), count, more: at + take >= items.length ? s.more || 0 : 0 };
      if (at > 0) piece.legend = null;
      parts[parts.length - 1].push(piece); used += take / c; at += take;
      if (at < items.length) next();
    }
  }
  return parts.filter(ps => ps.length);
}

// One image's sections, laid out for the format and tile size.
function layout(p, secs, o) {
  const phone = o.size === 'phone', mult = TILE[o.tiles] || 1;
  const tiles = (s) => ['grid', 'wall'].includes(kindOf(s)) ? (s.items?.length || 0) + (s.more ? 1 : 0) : 0;
  const n = secs.reduce((a, s) => a + tiles(s), 0);
  const toWall = (s) => kindOf(s) === 'grid' ? { ...s, type: 'wall', rc: s.rc || '#8b93b0' } : s;
  p = { ...p };
  if (p.part) p.kicker = [p.kicker, 'Part ' + p.part.i + ' of ' + p.part.n].filter(Boolean).join(' · ');

  if (phone) {
    secs = secs.map(s => ({ ...toWall(s), legend: kindOf(s) === 'sprites' ? s.legend : null, cols: kindOf(s) === 'sets' ? 1 : s.cols === 2 ? 1 : s.cols }));
    p.phone = true; p.width = 540; p.scale = 2; p.stats = (p.stats || []).slice(0, 3); p.lineup = null;
    p.fixed = secs.length > 0 && secs.every(s => ['wall', 'sets'].includes(kindOf(s)));
    if (p.fixed) p.subtitle = null;
    p.cols = clamp(Math.round(5 * mult), 3, 8); p.fitAll = !!o.all;
  } else if (p.kind === 'wall' && p.cols && !p.part) {
    p.cols = clamp(Math.round(p.cols * mult), 4, 34);
  } else if (n > 64 || (p.part && secs.some(s => kindOf(s) === 'wall'))) {
    const L = wallLayout(n);
    secs = secs.map(toWall); p.width = L.width; p.scale = L.scale; p.cols = clamp(Math.round(L.cols * mult), 4, 34);
  } else {
    p.gcols = clamp(Math.round(8 * mult), 4, 12);
  }
  p.sections = secs;
  return p;
}

const ICON = {
  wide: '<svg viewBox="0 0 24 24"><rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4 17.5v1A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-1"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3.5 7A2.5 2.5 0 0 1 6 4.5h3.6l2 2.2H18A2.5 2.5 0 0 1 20.5 9.2V17a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 17z"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};
const fmtBytes = (b) => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';

export function openShare({ title = 'Share', choices, who = '' }) {
  choices = choices.filter(Boolean);
  let current = choices[0].key, cust = '', seq = 0, file = null, timer = null, knownWho = who, shots = [], at = 0;
  const o = { ...DEFAULTS };
  const cache = new Map();
  const groups = [...new Set(choices.map(c => c.group || ''))];

  const card = openModal(`<div class="studio">
    <div class="st-stage"><div class="st-frame"><img class="st-img" alt="" title="Click to see it full size"></div>
      <div class="st-wait"><i></i><span>Making your image…</span></div>
      <div class="st-meta"><span id="st-dims"></span><span id="st-size"></span></div>
      <div class="st-parts" hidden><button class="st-pnav prev" data-step="-1" aria-label="Previous image">${ICON.chev}</button><div class="st-strip"></div><button class="st-pnav" data-step="1" aria-label="Next image">${ICON.chev}</button></div></div>
    <aside class="st-side">
      <div class="st-head"><h2>${esc(title)}</h2><p>Made on this PC. It only goes where you paste or save it.</p></div>
      <div class="st-scroll">
        <div class="st-field"><div class="st-label">Image</div>
          <div class="st-dd"><button class="st-dd-btn" aria-haspopup="listbox" aria-expanded="false"><span class="st-dd-txt"><b></b><small></small></span>${ICON.chev}</button>
            <div class="st-dd-menu" role="listbox" hidden>${groups.map(g => `${g ? `<div class="st-dd-group">${esc(g)}</div>` : ''}${choices.filter(c => (c.group || '') === g).map(c => `<button role="option" data-k="${esc(c.key)}"><span><b>${esc(c.label)}</b>${c.hint ? `<small>${esc(c.hint)}</small>` : ''}</span><i>${ICON.tick}</i></button>`).join('')}`).join('')}</div></div></div>
        <div class="st-field"><div class="st-label">Format</div>
          <div class="st-seg" data-o="size"><button data-v="full">${ICON.wide}<span>Wide<small>PC, Discord</small></span></button><button data-v="phone">${ICON.phone}<span>Phone<small>9:16 story</small></span></button></div></div>
        <label class="st-row" data-row="all"><span><b>Show everything</b><small id="st-all-sub">Every item, not just the highlights</small></span><span class="toggle"><input type="checkbox" data-o="all"><i></i></span></label>
        <label class="st-row" data-row="split"><span><b>Split into several images</b><small id="st-split-sub">Bigger tiles, easier to read</small></span><span class="toggle"><input type="checkbox" data-o="split"><i></i></span></label>
        <div class="st-field" data-row="tiles"><div class="st-label">Tile size</div>
          <div class="st-seg st-seg-3" data-o="tiles"><button data-v="s">Small</button><button data-v="m">Medium</button><button data-v="l">Large</button></div></div>
        <label class="st-row" data-row="names"><span><b>Names on tiles</b><small>The item name under each picture</small></span><span class="toggle"><input type="checkbox" data-o="names"><i></i></span></label>
        <label class="st-row" data-row="who" hidden><span><b>Your Epic name</b><small id="st-who-sub">Show it on the image</small></span><span class="toggle"><input type="checkbox" data-o="showName"><i></i></span></label>
        <div class="st-field"><div class="st-label">Title</div><input class="input st-title" maxlength="80" spellcheck="false"></div>
        <div class="st-field"><div class="st-label">Theme</div>
          <div class="st-themes">${THEMES.map(([k, l]) => `<button class="st-theme t-${k}" data-v="${k}" title="${l}"><i></i><span>${l}</span></button>`).join('')}</div></div>
      </div>
      <div class="st-acts"><button class="button st-copy" id="sh-copy" disabled>${ICON.copy}<span>Copy image</span></button>
        <button class="button-grey st-saveall" id="sh-all" hidden disabled>${ICON.save}<span>Save all images</span></button>
        <div class="st-acts2"><button class="button-grey" id="sh-save" disabled>${ICON.save}<span>Save as…</span></button><button class="button-grey" id="sh-folder" disabled>${ICON.folder}<span>Show in folder</span></button></div></div>
    </aside></div>`);

  const $ = (s) => card.querySelector(s);
  const stage = $('.st-stage'), img = $('.st-img'), wait = $('.st-wait span'), acts = card.querySelectorAll('.st-acts button');
  const ddBtn = $('.st-dd-btn'), menu = $('.st-dd-menu'), titleIn = $('.st-title');
  const partsBar = $('.st-parts'), strip = $('.st-strip'), allBtn = $('#sh-all');

  // show one finished image of the set
  function show(i) {
    at = Math.max(0, Math.min(shots.length - 1, i)); const r = shots[at]; if (!r) return;
    file = r.file; img.src = r.preview; stage.style.setProperty('--zw', (r.cssWidth || 1200) + 'px');
    $('#st-dims').textContent = (shots.length > 1 ? 'Image ' + (at + 1) + ' of ' + shots.length + '  ·  ' : '') + (r.width && r.height ? r.width.toLocaleString() + ' × ' + r.height.toLocaleString() : '');
    $('#st-size').textContent = r.bytes ? fmtBytes(r.bytes) + (/\.jpg$/i.test(r.file) ? ' JPEG' : ' PNG') : '';
    strip.querySelectorAll('button').forEach((b, k) => { b.classList.toggle('on', k === at); if (k === at) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    partsBar.querySelectorAll('.st-pnav').forEach(b => { b.disabled = at + Number(b.dataset.step) < 0 || at + Number(b.dataset.step) >= shots.length; });
    $('#sh-copy span').textContent = shots.length > 1 ? 'Copy image ' + (at + 1) : 'Copy image';
  }

  function paint() {
    const c = choices.find(x => x.key === current);
    ddBtn.querySelector('b').textContent = c.label; ddBtn.querySelector('small').textContent = c.hint || '';
    menu.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('on', b.dataset.k === current));
    card.querySelectorAll('.st-seg').forEach(seg => seg.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === o[seg.dataset.o])));
    card.querySelectorAll('input[data-o]').forEach(i => { i.checked = !!o[i.dataset.o]; });
    card.querySelectorAll('.st-theme').forEach(b => b.classList.toggle('active', b.dataset.v === o.theme));
    $('[data-row="who"]').hidden = !knownWho;
    if (knownWho) $('#st-who-sub').textContent = o.showName ? 'Showing “' + knownWho + '”' : 'Hidden. The image says “My” instead';
    stage.classList.toggle('phone', o.size === 'phone');
  }

  async function make() {
    const my = ++seq; file = null;
    stage.classList.remove('failed'); stage.classList.add('busy'); acts.forEach(b => { b.disabled = true; });
    wait.textContent = 'Making your image…';
    paint();
    try {
      const c = choices.find(x => x.key === current);
      const raw = await c.build(o.size, o);
      if (my !== seq) return;
      const fw = (raw?.footer || '').replace(/^by /, ''); if (fw && !knownWho) { knownWho = fw; paint(); }
      titleIn.placeholder = raw?.title || '';
      const f = finish(raw, { ...o, title: cust }, knownWho);
      const many = f.payloads.length;
      card.querySelectorAll('[data-row="tiles"], [data-row="names"]').forEach(r => r.classList.toggle('off', !f.hasTiles));
      $('[data-row="split"]').classList.toggle('off', f.canSplit < 2);
      $('#st-split-sub').textContent = f.canSplit < 2 ? 'It all fits on one image already' : o.split ? many + ' images with big tiles' : 'Make ' + f.canSplit + ' images with bigger tiles, easier to read';
      $('#st-all-sub').textContent = o.all ? (f.tiles > 64 ? f.tiles.toLocaleString() + ' tiles, every one of them' : 'Every item, not just the highlights') : f.capped ? 'Showing the highlights' : 'Everything already fits';
      const out = [];
      for (let i = 0; i < many; i++) {
        const key = current + '|' + JSON.stringify(f.payloads[i]);
        let r = cache.get(key);
        if (!r) {
          wait.textContent = many > 1 ? 'Making image ' + (i + 1) + ' of ' + many + '…' : f.tiles > 150 ? 'Drawing ' + f.tiles.toLocaleString() + ' tiles. Big ones take a few seconds…' : 'Making your image…';
          r = { ...(await window.fc.share.render(f.payloads[i])), cssWidth: f.payloads[i].width || 1200 };
          cache.set(key, r);
        }
        if (my !== seq || !document.body.contains(card)) return;
        out.push(r);
      }
      shots = out;
      partsBar.hidden = many < 2; allBtn.hidden = many < 2; stage.classList.toggle('multi', many > 1);
      allBtn.querySelector('span').textContent = 'Save all ' + many + ' images';
      strip.innerHTML = many < 2 ? '' : shots.map((r, i) => `<button title="Image ${i + 1}"><img src="${r.preview}" alt=""><b>${i + 1}</b></button>`).join('');
      strip.querySelectorAll('button').forEach((b, i) => b.onclick = () => show(i));
      show(at < many ? at : 0);
      stage.classList.remove('busy'); acts.forEach(b => { b.disabled = false; }); show(at);
    } catch (e) {
      if (my !== seq) return;
      stage.classList.remove('busy'); stage.classList.add('failed');
      wait.textContent = 'Could not make the image: ' + String(e.message || e).replace(/^.*Error: /, '');
    }
  }
  partsBar.querySelectorAll('.st-pnav').forEach(b => b.onclick = () => show(at + Number(b.dataset.step)));
  img.onclick = () => stage.classList.toggle('zoom');
  const soon = (ms = 0) => { clearTimeout(timer); paint(); timer = setTimeout(make, ms); };
  const set = (k, v) => { o[k] = v; Promise.resolve(window.fc.store.set('shareStudio', { ...o })).catch(() => {}); soon(); };

  // the image picker
  const openMenu = (on) => { menu.hidden = !on; ddBtn.setAttribute('aria-expanded', String(on)); if (on) (menu.querySelector('.on') || menu.querySelector('[data-k]'))?.focus(); };
  ddBtn.onclick = () => openMenu(menu.hidden);
  menu.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { openMenu(false); ddBtn.focus(); if (b.dataset.k === current) return; current = b.dataset.k; cust = ''; titleIn.value = ''; at = 0; soon(); });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('[data-k]')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); openMenu(false); ddBtn.focus(); }
  });
  card.addEventListener('mousedown', (e) => { if (!menu.hidden && !e.target.closest('.st-dd')) openMenu(false); });

  card.querySelectorAll('.st-seg').forEach(seg => seg.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { if (o[seg.dataset.o] !== b.dataset.v) set(seg.dataset.o, b.dataset.v); }));
  card.querySelectorAll('input[data-o]').forEach(i => i.onchange = () => set(i.dataset.o, i.checked));
  card.querySelectorAll('.st-theme').forEach(b => b.onclick = () => { if (o.theme !== b.dataset.v) set('theme', b.dataset.v); });
  titleIn.oninput = () => { cust = titleIn.value; clearTimeout(timer); timer = setTimeout(make, 650); };

  // copying: the button says what's happening, and a copy that didn't take says so instead of failing quietly
  $('#sh-copy').onclick = async () => {
    const btn = $('#sh-copy'), label = btn.querySelector('span'), was = label.textContent;
    if (!file || btn.dataset.busy) return;
    btn.dataset.busy = '1'; label.textContent = 'Copying…';
    try {
      const how = await window.fc.share.copy(file);
      label.textContent = 'Copied';
      toast(how === 'file' ? 'Image copied as a file. Paste it into Discord or a chat.' : 'Image copied. Paste it anywhere.');
    } catch {
      label.textContent = was;
      toast('Couldn’t copy: another app is holding the clipboard. Try again, or use Save.', { label: 'Try again', onClick: () => $('#sh-copy').click() });
    } finally { delete btn.dataset.busy; setTimeout(() => { if (label.textContent === 'Copied') label.textContent = was; }, 1600); }
  };
  $('#sh-save').onclick = async () => { if (!file) return; const p = await window.fc.share.save(file); if (p) toast('Image saved'); };
  $('#sh-folder').onclick = () => { if (file) window.fc.share.reveal(file); };
  allBtn.onclick = async () => { if (shots.length < 2) return; const dir = await window.fc.share.saveAll(shots.map(r => r.file)); if (dir) toast(shots.length + ' images saved'); };
  card.addEventListener('keydown', (e) => { if (shots.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('input, .st-dd')) { e.preventDefault(); show(at + (e.key === 'ArrowRight' ? 1 : -1)); } });
  card.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !e.target.closest('input') && !getSelection().toString()) { e.preventDefault(); $('#sh-copy').click(); } });

  paint();
  Promise.resolve(window.fc.store.get('shareStudio', null)).catch(() => null).then((saved) => {
    if (saved && typeof saved === 'object') for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k]) o[k] = saved[k];
    if (!TILE[o.tiles]) o.tiles = 'm';
    if (!THEMES.some(([k]) => k === o.theme)) o.theme = 'polaris';
    make();
  });
  return { close: closeModal };
}
