// The feedback form in Settings (the app's and the website's): an idea, a bug or anything else, sent anonymously to
// api.polaris.fm (server feedback.ts). Polaris keeps the text, its kind and the version; nothing about who sent it.
const KINDS = [
  ['idea', 'Idea', 'What would make Polaris better?'],
  ['bug', 'Bug', 'What went wrong, and on which page?'],
  ['other', 'Something else', 'Anything on your mind'],
];
const MAX = 2000;
const ERRORS = {
  too_short: 'A few more words, please.',
  too_long: `That’s over ${MAX.toLocaleString()} characters.`,
  too_many_links: 'Three links at most, please.',
  slow_down: 'That’s a lot at once. Try again in a minute.',
  daily_limit: 'That’s today’s limit from your network. Try again tomorrow.',
  busy: 'Feedback is full for today. Try again tomorrow.',
  offline: 'Couldn’t reach Polaris. Check your connection and try again.',
};

export function feedbackHtml() {
  return `<div class="setting fb-set"><div class="setting-l"><label for="fb-text">Feedback</label>
      <div class="hint">Ideas, bugs, anything. Anonymous: Polaris keeps what you write and the version you’re on, nothing about you.</div>
      <form class="fb" id="fb" novalidate>
        <div class="fb-kinds" role="radiogroup" aria-label="What kind">${KINDS.map(([k, label], i) => `<button type="button" role="radio" data-k="${k}" aria-checked="${i === 0}" class="${i === 0 ? 'on' : ''}">${label}</button>`).join('')}</div>
        <textarea id="fb-text" maxlength="${MAX}" rows="4" placeholder="${KINDS[0][2]}"></textarea>
        <input class="fb-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
        <div class="fb-foot"><span class="fb-msg" role="status"></span><span class="fb-count">0 / ${MAX.toLocaleString()}</span><button class="button" type="submit" disabled>Send</button></div>
      </form>
      <div class="fb-done" hidden><b>Sent. Thanks!</b><span>Every message gets read.</span><button class="button-grey btn-sm" type="button" id="fb-again">Send another</button></div>
    </div></div>`;
}

export function bindFeedback(root) {
  const form = root.querySelector('#fb'); if (!form || !window.fc.feedback) return;
  const ta = form.querySelector('textarea'), send = form.querySelector('[type=submit]'), msg = form.querySelector('.fb-msg'), count = form.querySelector('.fb-count'), done = root.querySelector('.fb-done');
  let kind = 'idea';
  const paint = () => { const n = ta.value.trim().length; count.textContent = `${ta.value.length.toLocaleString()} / ${MAX.toLocaleString()}`; count.classList.toggle('near', ta.value.length > MAX * 0.9); send.disabled = n < 3; };
  form.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
    kind = b.dataset.k;
    form.querySelectorAll('[data-k]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    ta.placeholder = KINDS.find(([k]) => k === kind)[2]; ta.focus();
  });
  ta.oninput = () => { msg.textContent = ''; msg.classList.remove('err'); paint(); };
  form.onsubmit = async (e) => {
    e.preventDefault(); if (send.disabled) return;
    send.disabled = true; send.textContent = 'Sending…'; msg.textContent = '';
    const r = await window.fc.feedback.send({ kind, text: ta.value, website: form.querySelector('.fb-hp').value }).catch(() => ({ error: 'offline' }));
    send.textContent = 'Send';
    if (r?.ok) { ta.value = ''; paint(); form.hidden = true; done.hidden = false; return; }
    msg.textContent = ERRORS[r?.error] || 'That didn’t send. Try again in a moment.'; msg.classList.add('err'); paint();
  };
  root.querySelector('#fb-again').onclick = () => { done.hidden = true; form.hidden = false; ta.focus(); };
  paint();
}
