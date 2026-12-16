// Llama screens: what Polaris shows when something can't load. Offline gets a piñata llama to bash while Polaris waits
// for the connection (it comes back on its own); errors and missing pages get their own llama and a clear next step.
// The pictures ship with the app (img/llama), so they show with no connection at all.
import { esc } from '../app.js';

const IMG = { offline: 'pinata', error: 'cursed', notfound: 'balloon', wait: 'chill' };
const COPY = {
  offline: ['You’re offline', 'Polaris can’t reach the internet. It reconnects on its own the moment you’re back. Bash the llama while you wait.'],
  error: ['This didn’t load', 'Something went wrong on the way. Try again; if it keeps happening, it usually clears up in a minute.'],
  notfound: ['This page floated off', 'There’s nothing here. The link may be old, or the page has moved.'],
};
// resolved from this file, so they work in the app and on the website (which serves the app from app/)
const pic = (n) => new URL(`../img/llama/${n}.webp`, import.meta.url).href;
const LOOT = ['#ffd23f', '#4ee6b4', '#a98bff', '#5fc8ff', '#ff6b81', '#ff9a3d'];

// kind: offline | error | notfound. actions: [[label, fn, primary?]]
export function llamaScreen(root, kind, { title, text, actions = [] } = {}) {
  const [t, p] = COPY[kind] || COPY.error;
  root.innerHTML = `<div class="ll ll-${kind}">
    <div class="ll-stage">${kind === 'offline' ? '<div class="ll-loot" aria-hidden="true"></div>' : ''}
      <button class="ll-img" type="button" ${kind === 'offline' ? 'aria-label="Bash the llama"' : 'tabindex="-1" aria-hidden="true"'}><img src="${pic(IMG[kind])}" alt="" draggable="false"></button>
      <span class="ll-shadow" aria-hidden="true"></span></div>
    <h2>${esc(title || t)}</h2><p>${esc(text || p)}</p>
    ${kind === 'offline' ? '<div class="ll-score" aria-live="polite"><b>0</b> loot</div>' : ''}
    <div class="ll-actions">${actions.map(([label, , primary], i) => `<button class="ll-btn${primary ? ' primary' : ''}" data-i="${i}">${esc(label)}</button>`).join('')}</div>
  </div>`;
  root.querySelectorAll('.ll-btn').forEach((b) => { b.onclick = () => actions[+b.dataset.i][1](); });
  if (kind === 'offline') pinata(root.querySelector('.ll'));
  return root.firstElementChild;
}

// the piñata: each hit wobbles it and throws loot; every tenth hit breaks it open with a big burst
function pinata(box) {
  const llama = box.querySelector('.ll-img'), loot = box.querySelector('.ll-loot'), score = box.querySelector('.ll-score b');
  let n = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const burst = (count, power) => {
    if (calm) return;
    for (let i = 0; i < count; i++) {
      const d = document.createElement('i'), a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3, v = power * (0.6 + Math.random() * 0.6);
      d.style.setProperty('--x', Math.cos(a) * v + 'px'); d.style.setProperty('--y', Math.sin(a) * v + 'px');
      d.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg'); d.style.background = LOOT[Math.floor(Math.random() * LOOT.length)];
      if (Math.random() < 0.3) d.className = 'star';
      loot.append(d); setTimeout(() => d.remove(), 1100);
    }
  };
  const hit = () => {
    n++; score.textContent = n.toLocaleString();
    llama.classList.remove('hit'); void llama.offsetWidth; llama.classList.add('hit');
    if (n % 10 === 0) { burst(34, 190); llama.classList.add('pop'); setTimeout(() => llama.classList.remove('pop'), 700); }
    else burst(7, 110);
  };
  llama.onclick = hit;
  llama.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hit(); } };
}

// Going offline while Polaris is open: a small banner, and when the connection is back, `onBack` (the page reloads
// what it couldn't). navigator.onLine can be wrong both ways, so a failed load also counts as offline.
let banner = null;
export function watchConnection(onBack) {
  const show = () => {
    if (banner) return;
    banner = document.createElement('div'); banner.className = 'll-banner'; banner.setAttribute('role', 'status');
    banner.innerHTML = `<img src="${pic('chill')}" alt=""><span><b>You’re offline.</b> Polaris shows what it already loaded and catches up when you’re back.</span>`;
    document.body.append(banner);
  };
  const hide = () => { if (!banner) return; banner.classList.add('out'); const b = banner; banner = null; setTimeout(() => b.remove(), 300); onBack?.(); };
  addEventListener('offline', show); addEventListener('online', hide);
  if (navigator.onLine === false) show();
}
export const looksOffline = (e) => navigator.onLine === false || /fetch failed|Failed to fetch|NetworkError|ENOTFOUND|ECONN|EAI_AGAIN|ERR_INTERNET|ERR_NAME|timed? ?out|network|offline/i.test(String(e?.message || e || ''));
