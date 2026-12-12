// The updating window: shows the step the main process is on. The look and the motion live in updater.css.
const $ = (id) => document.getElementById(id);

// a new line of text slides in; numbers ticking within one step just change
function setText(el, text, animate) {
  if (el.textContent === text) return;
  el.textContent = text;
  if (!animate) return;
  el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
}

const mb = (b) => (b / 1048576).toFixed(b < 10 * 1048576 ? 1 : 0);
let speed = 0, lastB = null, lastT = 0;
function detail(s) {
  if (s.phase !== 'download' || !s.total) { speed = 0; lastB = null; return s.sub || ''; }
  const now = performance.now();
  if (lastB != null && s.bytes > lastB && now > lastT) {
    const v = (s.bytes - lastB) / ((now - lastT) / 1000);
    speed = speed ? speed * 0.7 + v * 0.3 : v;
  }
  lastB = s.bytes; lastT = now;
  const parts = [`${mb(s.bytes)} / ${mb(s.total)} MB`];
  if (speed > 0) {
    parts.push(`${mb(speed)} MB/s`);
    const left = (s.total - s.bytes) / speed;
    if (left > 1) parts.push(left < 60 ? `${Math.ceil(left)}s left` : `${Math.ceil(left / 60)} min left`);
  }
  return parts.join(' · ');
}

let phase = null;
function paint(s) {
  if (!s) return;
  const step = s.phase !== phase; phase = s.phase;
  document.body.dataset.phase = s.phase || '';
  document.body.classList.toggle('failed', !!s.error);
  setText($('uw-title'), s.title || 'Updating Polaris', step);
  const sub = $('uw-sub');
  setText(sub, detail(s), step);
  sub.classList.toggle('wrap', !!s.error);
  const bar = $('uw-bar'), known = typeof s.pct === 'number';
  bar.hidden = !!s.error;
  bar.classList.toggle('busy', !known);
  bar.firstElementChild.style.width = known ? `${Math.max(2, Math.min(100, s.pct))}%` : '';
  if (known) bar.setAttribute('aria-valuenow', String(Math.round(s.pct))); else bar.removeAttribute('aria-valuenow');
  $('uw-ver').textContent = s.version ? `Polaris ${s.version}` : '';
  document.title = s.title || 'Updating Polaris';
  if (s.phase === 'launch' && step) setTimeout(() => document.body.classList.add('leaving'), 2700);
  const acts = $('uw-acts');
  acts.replaceChildren(...(s.actions || []).map(([key, label, primary]) => {
    const b = document.createElement('button');
    b.className = primary ? 'button' : 'button-grey';
    b.textContent = label;
    b.onclick = () => window.updater.act(key);
    return b;
  }));
  acts.hidden = !acts.childElementCount;
  acts.querySelector('.button')?.focus();
}

window.updater.onState(paint);
window.updater.ready().then((s) => paint(s || { phase: '', title: 'Updating Polaris' }));
