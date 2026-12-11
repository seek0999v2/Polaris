// "Share": renders a card of what is on screen to a PNG, previews it, and copies or saves it.
// openShare({ title, choices: [{ key, label, build: () => payload }] }) - one choice hides the switcher.
import { esc, openModal, closeModal, toast } from '../app.js';

export function openShare({ title = 'Share', choices }) {
  let current = choices[0].key, file = null, seq = 0;
  const card = openModal(`<div class="share-modal">
    <div class="share-h"><h2>${esc(title)}</h2>${choices.length > 1 ? `<div class="share-seg">${choices.map(c => `<button data-k="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>` : ''}</div>
    <div class="share-view"><div class="share-wait"><i></i><span>Making your image…</span></div><img class="share-img" alt=""></div>
    <div class="share-acts"><button class="button-grey" id="sh-folder" disabled>Show in folder</button><button class="button-grey" id="sh-save" disabled>Save as…</button><button class="button" id="sh-copy" disabled>Copy image</button></div>
  </div>`);
  const view = card.querySelector('.share-view'), img = card.querySelector('.share-img'), btns = card.querySelectorAll('.share-acts button');
  const busy = (on) => { view.classList.toggle('busy', on); btns.forEach(b => { b.disabled = on; }); };
  async function make() {
    const my = ++seq; file = null; busy(true);
    card.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('active', b.dataset.k === current));
    try {
      const payload = await choices.find(c => c.key === current).build();
      const r = await window.fc.share.render(payload);
      if (my !== seq || !document.body.contains(card)) return;
      file = r.file; img.src = r.preview; busy(false);
    } catch (e) {
      if (my !== seq) return;
      view.classList.remove('busy'); view.classList.add('failed');
      card.querySelector('.share-wait span').textContent = 'Could not make the image: ' + String(e.message || e).replace(/^.*Error: /, '');
    }
  }
  card.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { if (b.dataset.k === current) return; current = b.dataset.k; view.classList.remove('failed'); card.querySelector('.share-wait span').textContent = 'Making your image…'; make(); });
  card.querySelector('#sh-copy').onclick = async () => { if (!file) return; await window.fc.share.copy(file); toast('Image copied. Paste it anywhere.'); };
  card.querySelector('#sh-save').onclick = async () => { if (!file) return; const p = await window.fc.share.save(file); if (p) toast('Image saved'); };
  card.querySelector('#sh-folder').onclick = () => { if (file) window.fc.share.reveal(file); };
  make();
  return { close: closeModal };
}
