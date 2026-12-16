import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/400-italic.css';
import '@fontsource/lora/600.css';
import { App } from '@capacitor/app';
import './styles/classical.css';
import './styles/app.css';
import { LibraryScene } from './scene.js';
import { searchBooks, loadKitapyurduDetail, coverColor } from './books.js';

const KEY = 'kutuphanem-v1';
const SW = ['#6b2a22', '#2f4a3a', '#1f2d44', '#8a6a3a', '#4a3a5a', '#2a2622', '#9b3b2f', '#3c5560'];
const GENRES = ['Roman', 'Kurgu dışı', 'Şiir', 'Tarih', 'Felsefe', 'Bilim', 'Biyografi', 'Deneme'];
const STATUSES = ['Okunacak', 'Okunuyor', 'Bitti'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Yerel tarih (toISOString UTC verir; Türkiye'de gece yarısından sonra dünü gösterirdi).
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
let toastT = null;
function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast panel'; el.setAttribute('role', 'status'); document.querySelector('.app').appendChild(el); }
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 4000);
}

// ───────────────────────────── state
const state = { phase: 'intro', goal: '20', goalN: 0, books: {}, modal: null, form: null, hover: null, wide: false, day: false, sheet: null, found: null, free: false };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s) Object.assign(state, { goalN: s.goal || 0, goal: String(s.goal || 20), books: s.books || {}, day: !!s.day });
} catch (e) { /* fresh start */ }
const persist = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ goal: state.goalN, books: state.books, day: state.day })); }
  catch (e) { console.warn('Kaydedilemedi', e); toast('Kaydedilemedi: depolama alanı dolu olabilir.'); }
};
const doneCount = () => Object.keys(state.books).filter(k => +k < state.goalN).length;

// ───────────────────────────── scene
const scene = new LibraryScene($('stage'), {
  onHover: (s) => { state.hover = s; renderHud(); },
  onPick: (i) => openSlot(i),
  onWideChange: (w) => { state.wide = w; renderHud(); },
  onFreeChange: (v) => { state.free = v; renderHud(); },
  onFoundClear: () => { state.found = null; renderHud(); },
});
if (import.meta.env.DEV) window.__folio = scene;

// ───────────────────────────── chrome: top bar, intro, hud
const SUN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';

function renderChrome() {
  const shelf = state.phase === 'shelf';
  $('intro').hidden = shelf;
  $('goalReadout').hidden = !shelf;
  $('goalCount').textContent = `${doneCount()} / ${state.goalN}`;
  const tt = $('timeToggle'), label = state.day ? 'Akşam ışığına geç' : 'Gün ışığına geç';
  tt.innerHTML = state.day ? MOON : SUN; tt.title = label; tt.setAttribute('aria-label', label);
  renderHud();
}
function renderHud() {
  const shelf = state.phase === 'shelf', open = state.modal != null || state.sheet != null;
  $('hud').hidden = !shelf || open;
  $('zoom').hidden = !shelf || open;
  if (!shelf) return;
  const done = doneCount(), hb = state.hover != null ? state.books[state.hover] : null;
  $('hint').textContent = state.wide ? 'Etrafa bakmak için sürükleyin, yakınlaşmak için iki parmak kullanın.'
    : state.hover != null ? (hb ? `${hb.title}${hb.author ? ' — ' + hb.author : ''}` : `${state.hover + 1}. yer · boş`)
      : (done ? 'Ayrıntı eklemek veya güncellemek için bir kitap seçin.' : 'Rafınız hazır. İlk kitabınız için boş bir yere dokunun.');
  $('viewLabel').textContent = state.wide || state.free ? 'Rafıma dön' : 'Geniş görünüm';
  const fb = state.found != null ? state.books[state.found] : null;
  if (fb) $('hint').textContent = `${fb.title}${fb.author ? ' — ' + fb.author : ''} · ${state.found + 1}. yerde`;
  ['searchBtn', 'statsBtn', 'viewBtn', 'changeGoalBtn'].forEach(id => { $(id).hidden = !!fb; });
  $('openFoundBtn').hidden = $('doneFoundBtn').hidden = !fb;
  // Yakından bakarken alttaki panel küçülsün, raflar kapanmasın.
  const compact = state.free && !fb;
  $('hint').hidden = compact;
  if (compact) $('statsBtn').hidden = $('changeGoalBtn').hidden = true;
  $('progress').style.width = state.goalN ? Math.round(done / state.goalN * 100) + '%' : '0%';
}

$('goalInput').value = state.goal;
$('goalInput').addEventListener('input', (e) => { state.goal = e.target.value; });
$('goalInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitGoal(); });
$('reserveBtn').addEventListener('click', () => submitGoal());
document.querySelectorAll('.quick').forEach(b => b.addEventListener('click', () => { state.goal = b.dataset.n; $('goalInput').value = state.goal; }));
$('viewBtn').addEventListener('click', () => { if (state.free) scene.resetView(); else scene.setWide(!state.wide); });
$('zoomInBtn').addEventListener('click', () => scene.zoomStep(.65));
$('zoomOutBtn').addEventListener('click', () => scene.zoomStep(1.55));
$('changeGoalBtn').addEventListener('click', () => {
  state.phase = 'intro'; state.hover = null; state.wide = false; state.found = null;
  scene.clearHighlight();
  scene.phase = 'intro'; scene.unfocus(); renderChrome();
});
$('timeToggle').addEventListener('click', () => { state.day = !state.day; scene.setDay(state.day); persist(); renderChrome(); });

function submitGoal() {
  const N = Math.max(1, Math.min(120, parseInt(state.goal, 10) || 0));
  if (!N || !scene.renderer) return;
  // Hedef küçültülse de kayıtlı kitaplar silinmez; hedef büyütülünce geri gelir.
  const books = state.books;
  const hidden = Object.keys(books).filter(k => +k >= N).length;
  if (hidden) toast(`${hidden} kitap yeni hedefin dışında kaldı. Silinmedi; hedefi büyütünce geri gelir.`);
  document.activeElement?.blur();
  Object.assign(state, { goalN: N, goal: String(N), books, phase: 'shelf', wide: false });
  $('goalInput').value = state.goal;
  scene.setBooks(books); scene.reserve(N); scene.phase = 'shelf'; scene.wide = false; scene.focusZone(2.8);
  persist(); renderChrome();
}

// ───────────────────────────── catalogue card
let previewQ = null;
const queuePreview = () => {
  if (previewQ) return;
  previewQ = requestAnimationFrame(() => { previewQ = null; if (state.modal != null) scene.previewSlot(state.modal, { ...state.form }); });
};

function openSlot(i) {
  const b = state.books[i];
  state.form = { title: '', author: '', status: 'Okunuyor', start: today(), end: '', pages: '', current: '', rating: 0, notes: '', tags: [], color: SW[i % SW.length], cover: '', ...(b || {}) };
  state.form.tags = [...(state.form.tags || [])];
  state.modal = i; state.hover = null; state.found = null;
  scene.clearHighlight({ keep: i });
  scene.modalOpen = true; scene.pickSlot(i);
  renderHud();
  // Let the book slide off the shelf before the card lands on top of it.
  setTimeout(() => { if (state.modal === i) renderModal(); }, 180);
}
function closeModal({ keep } = {}) {
  const i = state.modal; if (i == null) return;
  state.modal = null; state.form = null; $('modalRoot').innerHTML = '';
  scene.modalOpen = false; if (!keep) scene.restoreSlot(i); scene.returnSlot(i);
  renderChrome();
}
function saveBook() {
  const i = state.modal, f = { ...state.form };
  if (!f.title.trim()) f.title = 'İsimsiz';
  state.books = { ...state.books, [i]: f }; persist();
  scene.setBooks(state.books); scene.fillSlot(i, f);
  closeModal({ keep: true });
}
function removeBook() {
  const i = state.modal, books = { ...state.books }; delete books[i];
  state.books = books; persist(); scene.setBooks(books); scene.emptySlot(i);
  closeModal({ keep: true });
}

const STAR = (on) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;

function renderModal() {
  const f = state.form, i = state.modal, canRemove = !!state.books[i];
  $('modalRoot').innerHTML = `
  <div class="backdrop" data-act="backdrop">
    <div class="card-c" role="dialog" aria-modal="true" aria-label="Katalog kartı">
      <div class="card-head">
        <span class="card-no">No. ${String(i + 1).padStart(2, '0')}</span>
        <span class="card-kind">Katalog kartı</span>
        <button class="btn btn-icon" data-act="close" style="width:28px;height:28px;" aria-label="Kapat"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
      </div>
      <div class="card-cover-col">
        <div class="plate cover-plate" id="coverPlate"></div>
        <label class="btn btn-secondary cover-btn">
          <span id="coverLabel"></span>
          <input type="file" accept="image/*" id="coverFile" style="display:none;">
        </label>
      </div>
      <div class="card-fields">
        <div class="f-row">
          <span class="f-lab">Kitap adı</span>
          <div class="title-wrap">
            <input class="f-in f-title" id="fTitle" value="${esc(f.title)}" placeholder="Kitap adı yazıp arayın…" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="suggest">
            <span class="search-spin" id="spin" hidden></span>
            <div class="suggest" id="suggest" role="listbox" hidden></div>
          </div>
        </div>
        <div class="f-row">
          <span class="f-lab">Yazar</span>
          <input class="f-in f-author" id="fAuthor" value="${esc(f.author)}" placeholder="—">
        </div>
        <div class="f-row dates">
          <span class="f-lab">Başlama</span>
          <input class="f-in f-date" type="date" id="fStart" value="${esc(f.start)}">
          <span class="f-lab">Bitirme</span>
          <input class="f-in f-date" type="date" id="fEnd" value="${esc(f.end)}">
        </div>
        <div class="f-row pages">
          <span class="f-lab">Sayfa</span>
          <input class="f-in f-num" type="number" min="0" id="fCurrent" inputmode="numeric" aria-label="Okunan sayfa" value="${esc(f.current)}" placeholder="0">
          <span class="f-of">/</span>
          <input class="f-in f-num" type="number" min="0" id="fPages" inputmode="numeric" aria-label="Toplam sayfa" value="${esc(f.pages)}" placeholder="320">
          <span class="f-pct" id="readPct"></span>
        </div>
        <div class="f-row">
          <span class="f-lab">Durum</span>
          <div class="statuses" id="statuses"></div>
        </div>
        <div class="f-row genre">
          <span class="f-lab">Tür</span>
          <div class="genres" id="genres"></div>
        </div>
        <div class="f-row rating">
          <span class="f-lab">Puan</span>
          <div class="stars" id="stars"></div>
          <span></span>
          <div class="swatches" id="swatches"></div>
        </div>
        <div class="f-row notes">
          <span class="f-lab">Notlar</span>
          <textarea class="f-notes" id="fNotes" rows="2" placeholder="Altını çizdiğiniz bir satır…">${esc(f.notes)}</textarea>
        </div>
        <div class="card-actions">
          ${canRemove ? '<button class="btn btn-ghost" data-act="remove" style="color:var(--color-accent-700);">Raftan kaldır</button>' : ''}
          <div class="grow"></div>
          <button class="btn btn-secondary" data-act="close">Vazgeç</button>
          <button class="btn btn-primary" data-act="save">Rafa yerleştir</button>
        </div>
      </div>
      <div class="card-hole"></div>
    </div>
  </div>`;
  bindModal();
  renderCardParts();
  // Tablette klavye kendiliğinden açılıp kartı kapatmasın.
  if (!f.title && !scene.touch) $('fTitle').focus();
}

function renderCardParts() {
  const f = state.form;
  // The drawn cover always sits underneath, so a slow or missing photo never leaves a blank plate.
  $('coverPlate').innerHTML = `<div class="cover-blank" style="background:${esc(f.color)}"><span class="t">${esc(f.title || 'Kitap adı')}</span><span class="a">${esc(f.author || 'Yazar')}</span></div>`
    + (f.cover ? `<img src="${esc(f.cover)}" alt="" onerror="this.remove()">` : '');
  $('coverLabel').textContent = f.cover ? 'Kapağı değiştir' : 'Kapak yükle';
  const cur = parseFloat(f.current) || 0, tot = parseFloat(f.pages) || 0;
  $('readPct').textContent = '%' + (tot > 0 ? Math.min(100, Math.round(cur / tot * 100)) : 0);
  $('statuses').innerHTML = STATUSES.map(l => `<button class="${f.status === l ? 'on' : ''}" data-status="${l}">${l}</button>`).join('');
  const tags = f.tags || [], allG = [...GENRES, ...tags.filter(t => !GENRES.includes(t))];
  $('genres').innerHTML = allG.map(g => `<button class="${tags.includes(g) ? 'on' : ''}" data-genre="${esc(g)}">${esc(g)}</button>`).join('');
  $('stars').innerHTML = [1, 2, 3, 4, 5].map(n => `<button data-star="${n}" aria-label="${n} yıldız">${STAR((f.rating || 0) >= n)}</button>`).join('');
  $('swatches').innerHTML = SW.map(c => `<button class="${f.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}" aria-label="Sırt rengi ${c}"></button>`).join('');
}

function setField(k, v, { preview = false } = {}) {
  state.form[k] = v;
  renderCardParts();
  if (preview) queuePreview();
}

function bindModal() {
  const root = $('modalRoot');
  const backdrop = root.querySelector('.backdrop');
  backdrop.addEventListener('click', (e) => { if (e.target.dataset.act === 'backdrop') closeModal(); });
  // Dinleyici her açılışta yenilenen öğeye bağlanır; kalıcı kapsayıcıda üst üste birikmesin.
  backdrop.addEventListener('click', onCardClick);
  const text = (id, k, preview) => $(id).addEventListener('input', (e) => { state.form[k] = e.target.value; if (k === 'title' || k === 'author' || k === 'current' || k === 'pages') renderCardParts(); if (preview) queuePreview(); });
  text('fAuthor', 'author', true); text('fStart', 'start'); text('fEnd', 'end');
  text('fCurrent', 'current'); text('fPages', 'pages'); text('fNotes', 'notes');
  $('fTitle').addEventListener('input', (e) => { state.form.title = e.target.value; renderCardParts(); queuePreview(); scheduleSearch(); });
  $('fTitle').addEventListener('keydown', onTitleKey);
  $('fTitle').addEventListener('blur', () => setTimeout(hideSuggest, 150));
  $('coverFile').addEventListener('change', onCoverFile);
}

function onCardClick(e) {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset, f = state.form;
  if (d.act === 'close') return closeModal();
  if (d.act === 'save') return saveBook();
  if (d.act === 'remove') return removeBook();
  if (d.status) {
    if (d.status === 'Bitti' && !f.end) { f.end = today(); $('fEnd').value = f.end; }
    return setField('status', d.status);
  }
  if (d.genre) { const tags = f.tags || []; return setField('tags', tags.includes(d.genre) ? tags.filter(x => x !== d.genre) : [...tags, d.genre]); }
  if (d.star) { const n = +d.star; return setField('rating', f.rating === n ? 0 : n); }
  if (d.color) return setField('color', d.color, { preview: true });
  if (d.pick != null) return applyResult(+d.pick);
}

function onCoverFile(e) {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, 360 / img.width), c = document.createElement('canvas');
      c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', .85);
      coverColor(url).then(col => { if (!state.form) return; state.form.cover = url; if (col) state.form.color = col; renderCardParts(); queuePreview(); });
    };
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
}

// ───────────────────────────── Open Library search in the Title field
let searchT = null, searchCtl = null, results = [], active = -1, resultSrc = '';
function scheduleSearch() {
  clearTimeout(searchT);
  const q = state.form.title.trim();
  if (q.length < 3) { hideSuggest(); return; }
  searchT = setTimeout(() => runSearch(q), 350);
}
async function runSearch(q) {
  if (searchCtl) searchCtl.abort();
  searchCtl = new AbortController();
  $('spin').hidden = false;
  try {
    const r = await searchBooks(q, { signal: searchCtl.signal });
    results = r.results; resultSrc = r.note ? `${r.note}; sonuçlar Open Library'den` : 'Kaynak: ' + r.source;
    active = -1; showSuggest();
  } catch (e) {
    if (e.name !== 'AbortError') { results = []; showSuggest('Kitap bilgisine ulaşılamadı. İnternetinizi kontrol edin ya da bilgileri elle yazın.'); }
  } finally { if ($('spin')) $('spin').hidden = true; }
}
function showSuggest(msg) {
  const el = $('suggest'); if (!el || state.modal == null) return;
  el.innerHTML = msg ? `<div class="s-empty">${esc(msg)}</div>`
    : results.length ? results.map((r, k) => `
      <button type="button" role="option" data-pick="${k}" class="${k === active ? 'active' : ''}" onmousedown="event.preventDefault()">
        ${r.thumb ? `<img class="thumb" src="${esc(r.thumb)}" alt="" loading="lazy">` : '<span class="thumb"></span>'}
        <span style="min-width:0"><div class="s-t">${esc(r.title)}</div><div class="s-a">${esc(r.author || 'Yazar bilinmiyor')}${r.publisher ? ' · ' + esc(r.publisher) : ''}</div></span>
        <span class="s-y">${esc(r.year)}</span>
      </button>`).join('') + `<div class="s-foot">${esc(resultSrc)}</div>`
      : '<div class="s-empty">Sonuç yok. Yazmaya devam edin ya da kartı elle doldurun.</div>';
  el.hidden = false; $('fTitle').setAttribute('aria-expanded', 'true');
}
function hideSuggest() {
  clearTimeout(searchT); if (searchCtl) searchCtl.abort();
  const el = $('suggest'); if (el) { el.hidden = true; el.innerHTML = ''; }
  if ($('fTitle')) $('fTitle').setAttribute('aria-expanded', 'false');
  if ($('spin')) $('spin').hidden = true;
}
function onTitleKey(e) {
  const open = !$('suggest').hidden && results.length;
  if (e.key === 'ArrowDown' && open) { e.preventDefault(); active = (active + 1) % results.length; showSuggest(); }
  else if (e.key === 'ArrowUp' && open) { e.preventDefault(); active = (active - 1 + results.length) % results.length; showSuggest(); }
  else if (e.key === 'Enter' && open && active >= 0) { e.preventDefault(); applyResult(active); }
  else if (e.key === 'Escape' && !$('suggest').hidden) { e.stopPropagation(); hideSuggest(); }
}
function applyResult(k) {
  const r = results[k]; if (!r || !state.form) return;
  const f = state.form;
  Object.assign(f, { title: r.title, author: r.author, olKey: r.key });
  if (r.pages) f.pages = String(r.pages);
  if (r.cover) f.cover = r.cover;
  if (r.genres.length) f.tags = [...new Set([...(f.tags || []), ...r.genres])];
  $('fTitle').value = f.title; $('fAuthor').value = f.author; $('fPages').value = f.pages;
  hideSuggest(); renderCardParts(); queuePreview();
  if (r.source === 'ky') {
    // Sayfa sayısı ve kapak ürün sayfasından gelir.
    $('coverLabel').textContent = 'Kapak yükleniyor…';
    loadKitapyurduDetail(r).then(d => {
      const cur = state.form; if (!cur || cur.olKey !== r.key) return;
      if (d.pages && !cur.pages) { cur.pages = d.pages; $('fPages').value = d.pages; }
      if (d.cover) {
        cur.cover = d.cover;
        coverColor(d.cover).then(col => { if (state.form && state.form.cover === d.cover) { if (col) state.form.color = col; renderCardParts(); queuePreview(); } });
      }
      renderCardParts(); queuePreview();
    }).catch(() => { renderCardParts(); toast('Kapak alınamadı. Kapağı elle yükleyebilirsiniz.'); });
    return;
  }
  if (r.cover) coverColor(r.cover).then(col => { if (col && state.form && state.form.cover === r.cover) { state.form.color = col; renderCardParts(); queuePreview(); } });
}

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (state.modal != null) closeModal(); else if (state.sheet) closeSheet();
});

// ───────────────────────────── arama ve istatistik
// Büyük/küçük harf ve Türkçe karakter duyarsız: "kurk" yazınca "Kürk" bulunur.
const fold = (s) => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
const allBooks = () => Object.entries(state.books).map(([k, b]) => ({ ...b, i: +k }));

function openSheet(kind) {
  if (state.found != null) dismissFound();
  state.sheet = kind; state.hover = null; scene.modalOpen = true;
  const title = kind === 'search' ? 'Kitap ara' : 'İstatistik';
  $('sheetRoot').innerHTML = `
  <div class="backdrop sheet-back">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="sheet-head">
        <h2>${title}</h2>
        <button type="button" class="btn btn-icon" data-close aria-label="Kapat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
      </div>
      ${kind === 'search' ? '<input class="input sheet-input" id="q" type="search" placeholder="Kitap adı veya yazar…" autocomplete="off" aria-label="Kitap adı veya yazar">' : ''}
      <div class="sheet-body" id="sheetBody"></div>
    </div>
  </div>`;
  const back = $('sheetRoot').firstElementChild;
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) return closeSheet();
    const hit = e.target.closest('[data-slot]');
    if (hit) showOnShelf(+hit.dataset.slot);
  });
  if (kind === 'search') {
    $('q').addEventListener('input', renderResults);
    renderResults(); $('q').focus();
  } else renderStats();
  renderHud();
}
function closeSheet() {
  if (!state.sheet) return;
  document.activeElement?.blur();
  state.sheet = null; $('sheetRoot').innerHTML = ''; scene.modalOpen = false;
  renderChrome();
}

function renderResults() {
  const words = fold($('q').value).split(/\s+/).filter(Boolean), books = allBooks();
  const list = books.filter(b => { const t = fold(`${b.title} ${b.author}`); return words.every(w => t.includes(w)); })
    .sort((a, b) => {
      const starts = (x) => words.length && (fold(x.title).startsWith(words[0]) || fold(x.author).startsWith(words[0])) ? 0 : 1;
      return starts(a) - starts(b) || String(a.title).localeCompare(String(b.title), 'tr');
    });
  $('sheetBody').innerHTML = !books.length ? '<p class="sheet-empty">Rafta henüz kitap yok.</p>'
    : !list.length ? '<p class="sheet-empty">Bu harflerle eşleşen kitap bulunamadı.</p>'
      : `<p class="sheet-count">${list.length} kitap</p>` + list.map(b => `
        <button type="button" class="found-row" data-slot="${b.i}">
          <span class="found-spine" style="background:${esc(b.color)}"></span>
          <span class="found-text"><b>${esc(b.title)}</b><i>${esc(b.author || 'Yazar bilinmiyor')}</i></span>
          <span class="found-meta">${esc(b.status)}<br>${b.i < state.goalN ? `${b.i + 1}. yer` : 'hedef dışı'}</span>
        </button>`).join('');
}

function showOnShelf(i) {
  if (i >= state.goalN) return toast('Bu kitap hedefin dışında. Görmek için okuma hedefini büyütün.');
  closeSheet();
  state.found = i; renderHud();
  // Klavye kapanıp ekran eski boyutuna dönsün, sonra kamera yaklaşsın.
  setTimeout(() => { if (state.found === i) scene.highlight(i); }, 250);
}
function dismissFound() { state.found = null; scene.clearHighlight(); renderHud(); }

function renderStats() {
  const books = allBooks(), shown = books.filter(b => b.i < state.goalN);
  const by = (s) => books.filter(b => b.status === s).length;
  const read = by('Bitti'), year = new Date().getFullYear();
  const pages = books.reduce((n, b) => n + (b.status === 'Bitti' ? (+b.pages || +b.current || 0) : (+b.current || 0)), 0);
  const rated = books.filter(b => b.rating > 0);
  const avg = rated.length ? (rated.reduce((n, b) => n + b.rating, 0) / rated.length).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : '—';
  const pct = state.goalN ? Math.min(100, Math.round(read / state.goalN * 100)) : 0;
  const top = (values) => {
    const m = new Map(); values.filter(Boolean).forEach(v => m.set(v, (m.get(v) || 0) + 1));
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')).slice(0, 5);
  };
  const tile = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  const table = (h, rows) => rows.length ? `<h4>${h}</h4>` + rows.map(([k, n]) => `<div class="stat-row"><span>${esc(k)}</span><span>${n}</span></div>`).join('') : '';
  $('sheetBody').innerHTML = `
    <div class="stats">
      ${tile(books.length, 'Kayıtlı kitap')}
      ${tile(shown.length, 'Rafa yerleştirilen')}
      ${tile(Math.max(0, state.goalN - shown.length), 'Boş yer')}
      ${tile(read, 'Okunan')}
      ${tile(by('Okunuyor'), 'Okunuyor')}
      ${tile(by('Okunacak'), 'Okunacak')}
    </div>
    <h4>Okuma hedefi</h4>
    <div class="stat-row"><span>${read} / ${state.goalN} kitap okundu</span><span>%${pct}</span></div>
    <div class="stat-bar"><div style="width:${pct}%"></div></div>
    <h4>Diğer</h4>
    <div class="stat-row"><span>${year} yılında bitirilen</span><span>${books.filter(b => b.status === 'Bitti' && String(b.end).startsWith(String(year))).length}</span></div>
    <div class="stat-row"><span>Okunan toplam sayfa</span><span>${pages.toLocaleString('tr-TR')}</span></div>
    <div class="stat-row"><span>Ortalama puan (5 üzerinden)</span><span>${avg}</span></div>
    ${table('En çok okunan yazarlar', top(books.filter(b => b.status === 'Bitti').map(b => b.author)))}
    ${table('Türlere göre kitaplar', top(books.flatMap(b => b.tags || [])))}`;
}

$('searchBtn').addEventListener('click', () => openSheet('search'));
$('statsBtn').addEventListener('click', () => openSheet('stats'));
$('openFoundBtn').addEventListener('click', () => { if (state.found != null) openSlot(state.found); });
$('doneFoundBtn').addEventListener('click', dismissFound);

// Android geri tuşu
App.addListener('backButton', () => {
  if (state.modal != null) {
    const s = $('suggest');
    if (s && !s.hidden) hideSuggest(); else closeModal();
  } else if (state.sheet) closeSheet();
  else if (state.found != null) dismissFound();
  else if (state.phase === 'shelf' && state.free) scene.resetView();
  else if (state.phase === 'shelf' && state.wide) scene.setWide(false);
  else if (state.phase === 'intro' && state.goalN > 0 && scene.renderer) { state.goal = String(state.goalN); submitGoal(); }
  else App.exitApp();
});

// ───────────────────────────── boot
scene.day = state.day;
scene.init({ goalN: state.goalN, books: state.books }).then(() => {
  $('loading').hidden = true;
  if (state.goalN > 0) state.phase = 'shelf';
  renderChrome();
}).catch((err) => {
  console.error(err);
  $('loading').textContent = 'Kütüphane açılamadı. Cihazda 3B grafik (WebGL) kullanılamıyor olabilir.';
});
