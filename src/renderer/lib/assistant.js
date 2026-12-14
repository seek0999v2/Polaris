// Ask: the assistant panel. Fortnite questions only; the server (api.polaris.fm) enforces that and the daily limit.
// The conversation lives in memory for this session only; nothing is saved on this PC or on the server.
import { esc } from '../app.js';

const SUGGEST = ['What’s in the shop today?', 'Which sprites can I get right now?', 'Thunder Shotgun stats', 'When is Renegade Raider back?'];
let panel = null, convo = [], busy = false, remaining = null, pageNow = () => '';
// what Ask is doing right now, as the server reports it: each step it has finished, and the one it's on
let steps = [];
const STEP_TEXT = { reading: 'Reading your question', thinking: 'Thinking', checking: 'Double-checking the answer' };
const stepText = (s) => (s.step === 'tool' ? s.label : STEP_TEXT[s.step]) || 'Working';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICON_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.6 8 8 1.5-8 1.6-1.6 7.9-1.5-7.9-8-1.6 8-1.5z"/></svg>';
const ICON_DONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function working() {
  const now = steps.length ? steps[steps.length - 1] : 'Sending';
  return `<div class="ask-work" aria-label="${esc(now)}">${steps.slice(0, -1).slice(-3).map((s) => `<div class="ask-step done">${ICON_DONE}<span>${esc(s)}</span></div>`).join('')}<div class="ask-step now">${ICON_STAR}<span>${esc(now)}</span></div></div>`;
}
function paintWorking() {
  const el = panel?.querySelector('.ask-work'); if (!el) return;
  el.outerHTML = working();
  const log = panel.querySelector('.ask-log'); log.scrollTop = log.scrollHeight;
}
// the checked answer arrives whole; it is shown word by word, quickly, then its sources
function reveal(m) {
  const bubbles = panel.querySelectorAll('.ask-msg.them'), el = bubbles[bubbles.length - 1], log = panel.querySelector('.ask-log');
  const finish = () => { m.revealing = false; render(); };
  if (!el || still()) { finish(); return; }
  const words = m.content.split(/(\s+)/); let n = 0;
  const per = Math.max(2, Math.ceil(words.length / 40));
  const tick = () => {
    if (!m.revealing) return;
    n = Math.min(words.length, n + per);
    el.innerHTML = format(words.slice(0, n).join(''));
    log.scrollTop = log.scrollHeight;
    if (n < words.length) setTimeout(tick, 16); else finish();
  };
  tick();
}

const ICON_SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h14m0 0-6-6m6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// replies are plain text: paragraphs, "- " lists and **bold**, nothing else
function format(text) {
  const out = []; let list = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    const li = /^[-•*]\s+(.*)/.exec(line);
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (li) { if (!list) { list = []; out.push(list); } list.push(`<li>${inline(li[1])}</li>`); continue; }
    list = null;
    if (line) out.push(`<p>${inline(line)}</p>`);
  }
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.join('')}</ul>` : x)).join('');
}

// where an answer came from: Polaris's data by kind, and any Epic pages it used (only ever fortnite.com or epicgames.com)
const EPIC = /^https:\/\/([a-z0-9-]+\.)*(fortnite\.com|epicgames\.com)\//i;
function sources(m) {
  const kinds = (m.sources || []).filter((s) => typeof s === 'string').slice(0, 4);
  const links = (m.links || []).filter((l) => l && EPIC.test(String(l.url))).slice(0, 3);
  if (!kinds.length && !links.length) return '';
  return `<div class="ask-src">${kinds.length ? `<span>From ${kinds.map(esc).join(', ')}</span>` : ''}${links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" title="${esc(l.url)}">${esc(String(l.title || 'Epic').slice(0, 60))} ↗</a>`).join('')}</div>`;
}

function render() {
  const log = panel.querySelector('.ask-log');
  log.innerHTML = convo.length ? convo.map((m) => m.role === 'user'
    ? `<div class="ask-msg me">${esc(m.content)}</div>`
    : `<div class="ask-msg them${m.blocked ? ' blocked' : ''}${m.note ? ' note' : ''}">${m.revealing ? '' : format(m.content)}</div>${m.blocked || m.note || m.revealing ? '' : sources(m)}`).join('')
    + (busy ? working() : '')
    : `<div class="ask-empty"><b>Ask about Fortnite</b><span>The shop, every cosmetic and pass, this season’s weapon stats, sprites, the map, Infinite and patch notes. Answered from the game files, the cosmetics catalogue and Epic’s own sites.</span>
       <div class="ask-sugg">${SUGGEST.map((s) => `<button class="ask-chip">${esc(s)}</button>`).join('')}</div></div>`;
  log.querySelectorAll('.ask-chip').forEach((b) => { b.onclick = () => send(b.textContent); });
  log.scrollTop = log.scrollHeight;
  panel.querySelector('.ask-left').textContent = remaining == null ? 'Fortnite questions only' : `Fortnite questions only · ${remaining} left today`;
  panel.querySelector('.ask-send').disabled = busy;
  panel.querySelector('.ask-new').hidden = !convo.length;
}

async function send(text) {
  const q = String(text || '').trim().slice(0, 1500);
  if (!q || busy) return;
  convo.push({ role: 'user', content: q });
  steps = []; busy = true; render();
  const r = await window.fc.ai.ask({ page: pageNow(), messages: convo.filter((m) => !m.note).map(({ role, content, sig }) => ({ role, content, sig })) });
  busy = false;
  if (typeof r.remaining === 'number') remaining = r.remaining;
  if (r.reply) { const m = { role: 'assistant', content: r.reply, sig: r.sig, blocked: !!r.blocked, sources: r.sources, links: r.links, revealing: true }; convo.push(m); render(); reveal(m); return; }
  else {
    const reset = r.resetsAt ? new Date(r.resetsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    const NOT_ELIGIBLE = {
      unverified_email: 'Ask needs an Epic account with a verified email. Verify it on epicgames.com, then try again.',
      new_account: 'Ask is for established Fortnite accounts. This one is too new for now.',
      too_little_play: 'Ask is for established Fortnite accounts. This one doesn’t have enough play on it yet.',
      too_many_accounts_pc: 'This PC has used Ask with too many Epic accounts lately.',
      too_many_pcs: 'This account has used Ask on too many PCs lately.',
      network_busy: 'Too many new accounts have started using Ask from your network today. Try again tomorrow.',
      cooldown: 'This PC can try again tomorrow.',
    };
    const note = r.error === 'epic_sign_in' ? (r.again ? 'Your Ask pass ran out. Sign in with Epic again (top right) to keep going.' : 'Ask is for Fortnite players. Sign in with your Epic account (top right) to use it.')
      : r.error === 'not_eligible' ? NOT_ELIGIBLE[r.why] || 'This account can’t use Ask right now.'
      : r.error === 'slow_down' ? 'That’s a lot of questions at once. Give it a minute.'
      : r.error === 'daily_limit' ? `That’s today’s questions used up. More from ${reset}.`
      : r.error === 'resting' ? `The assistant is resting until ${new Date(r.resetsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.`
      : r.error === 'offline' || r.status === 0 ? 'Couldn’t reach Polaris’s server. Check your connection and try again.'
      : 'Something went wrong. Try again in a minute.';
    if (r.error === 'daily_limit') remaining = 0;
    convo.pop(); // the question wasn't answered: give it back to the input
    panel.querySelector('textarea').value = q;
    convo.push({ role: 'assistant', content: note, note: true });
  }
  render();
}

// ---- reading the game files (app only): a switch, its state, and a check every few seconds while the panel is open
let filesTimer = null;
function filesSetup() {
  const box = panel.querySelector('.ask-files'); if (!box || !window.fc.ai.files) return;
  box.hidden = false;
  const cb = box.querySelector('input'), info = box.querySelector('.ask-files-info');
  cb.onchange = async () => {
    if (cb.checked && !(await window.fc.store.get('askFilesExplained', false))) { cb.checked = false; info.hidden = false; return; }
    paintFiles(await window.fc.ai.setFiles(cb.checked));
  };
  box.querySelector('.ask-files-again').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Checking…'; paintFiles(await window.fc.ai.files().catch(() => null)); b.disabled = false; b.textContent = 'Check again'; };
  info.onclick = async (e) => {
    const b = e.target.closest('[data-files]'); if (!b) return;
    info.hidden = true;
    if (b.dataset.files === 'on') { await window.fc.store.set('askFilesExplained', true); cb.checked = true; paintFiles(await window.fc.ai.setFiles(true)); }
  };
}
function paintFiles(st) {
  const box = panel?.querySelector('.ask-files'); if (!box || !st) return;
  box.querySelector('input').checked = !!st.on;
  box.classList.toggle('on', !!st.on); box.classList.toggle('blocked', !!st.on && !st.ok);
  const open = !!st.on && st.why === 'game_open';
  box.classList.toggle('ready', !!st.on && !!st.ok);
  box.querySelector('.ask-files-req').hidden = !st.closedOnly;
  box.querySelector('.ask-files-st').textContent = !st.on ? 'Off: answers come from Polaris’s data and Epic’s sites'
    : st.ok ? (st.gameOpen ? 'On: reads while Fortnite runs, at the lowest priority' : 'On: Ask can read your Fortnite files')
    : open ? 'Waiting for Fortnite to close' : (st.text || 'Not available right now');
  // the big orange line while the game is open, so nobody wonders why it isn't reading anything
  const warn = box.querySelector('.ask-files-open');
  warn.hidden = !open;
  if (open && st.what) warn.querySelector('small').textContent = `Polaris can see ${st.what} running. Close Fortnite completely (and wait for it to fully exit) so Ask can read its files. Questions still work meanwhile, from Polaris’s data.`;
  box.title = st.on && !st.ok && !open && st.text ? st.text : '';
  const ta = panel.querySelector('textarea'); if (ta) ta.placeholder = open ? 'Ask about Fortnite (close Fortnite to let Ask read its files)' : 'Ask about Fortnite';
}
async function filesPaint() {
  if (!panel?.querySelector('.ask-files') || !window.fc.ai.files) return;
  const tick = async (first) => { if (!first && !panel.classList.contains('open')) { clearInterval(filesTimer); filesTimer = null; return; } paintFiles(await window.fc.ai.files().catch(() => null)); };
  await tick(true);
  clearInterval(filesTimer); filesTimer = setInterval(tick, 8000);
}

async function firstTime() {
  if (await window.fc.store.get('askNoticeSeen', false)) return;
  const n = panel.querySelector('.ask-notice'); n.hidden = false;
  n.querySelector('button').onclick = () => { n.hidden = true; window.fc.store.set('askNoticeSeen', true); panel.querySelector('textarea').focus(); };
}

export function initAssistant(getPage) {
  pageNow = getPage;
  window.fc.ai.onStep?.((s) => { if (!busy) return; const text = stepText(s); if (steps[steps.length - 1] !== text) steps.push(text); paintWorking(); });
}

export function openAssistant(prefill = '') {
  if (!panel) {
    panel = document.createElement('aside');
    panel.className = 'ask'; panel.setAttribute('aria-label', 'Ask about Fortnite');
    panel.innerHTML = `
      <div class="ask-head"><div><b>Ask</b><span class="ask-left">Fortnite questions only</span></div>
        <button class="ask-new" title="Start over" hidden>New chat</button><button class="ask-x" title="Close">✕</button></div>
      ${window.__web ? '' : `<div class="ask-files" hidden>
        <label class="ask-switch"><input type="checkbox"><i></i><span><b>Read my Fortnite files <em class="ask-files-req" hidden>Fortnite closed only</em></b><small class="ask-files-st"></small></span></label>
        <div class="ask-files-open" hidden><span class="ask-files-dot"></span><div><b>Fortnite is open</b><small>Close Fortnite completely (and wait for it to fully exit) so Ask can read its files. Questions still work meanwhile, from Polaris’s data.</small></div><button class="ask-files-again" title="Check again">Check again</button></div>
        <div class="ask-files-info" hidden><p class="ask-files-must">Works while you play: it reads at the lowest priority, so your game always comes first.</p><p>Ask can search the Fortnite install on this PC when Polaris’s data doesn’t have the answer: item names, descriptions, quests, sprites, anything in the current build. It only reads the files on disk, never the game itself, and changes nothing. Only the short results it needs go to Polaris’s server with your question.</p><div><button class="button" data-files="on">Turn it on</button><button class="button-grey" data-files="cancel">Not now</button></div></div>
      </div>`}
      <div class="ask-notice" hidden><p>Ask is for signed-in Fortnite players. ${window.__web ? 'When you sign in with Epic here, Polaris’s server (api.polaris.fm) checks your profile once to see that the account is an established one, then ends the session; it never gets your password and keeps nothing.' : 'Once a week, Polaris shows Polaris’s server (api.polaris.fm) a one-time code so it can check with Epic that your account is an established one; it never gets your password or keeps your sign-in.'} What you type is answered by Claude, an AI made by Anthropic. Chats aren’t kept. Answers can be wrong, so check prices and dates on the pages.</p><button class="button">Got it</button></div>
      <div class="ask-log" aria-live="polite"></div>
      <form class="ask-form"><textarea rows="1" maxlength="1500" placeholder="Ask about Fortnite"></textarea><button class="ask-send" title="Send" type="submit">${ICON_SEND}</button></form>`;
    document.body.append(panel);
    const ta = panel.querySelector('textarea');
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
    ta.oninput = grow;
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); panel.querySelector('form').requestSubmit(); } };
    panel.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = ta.value; ta.value = ''; grow(); send(v); };
    panel.querySelector('.ask-x').onclick = closeAssistant;
    filesSetup();
    panel.querySelector('.ask-new').onclick = () => { convo = []; render(); ta.focus(); };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel?.classList.contains('open') && !document.querySelector('#modal:not(.hidden)')) closeAssistant(); });
    render(); firstTime();
  }
  filesPaint();
  void panel.offsetWidth; // let the closed position render first, so it slides in
  panel.classList.add('open');
  document.getElementById('ask-btn')?.classList.add('active');
  const ta = panel.querySelector('textarea');
  if (prefill) { ta.value = prefill; ta.dispatchEvent(new Event('input')); }
  setTimeout(() => ta.focus(), 180);
}

export function closeAssistant() {
  panel?.classList.remove('open');
  document.getElementById('ask-btn')?.classList.remove('active');
}
export const toggleAssistant = () => (panel?.classList.contains('open') ? closeAssistant() : openAssistant());
