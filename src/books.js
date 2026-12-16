// Open Library üzerinden kitap arama (free, no key, CORS-enabled — covers too, so they can
// be painted onto the 3D book).
const SEARCH = 'https://openlibrary.org/search.json';
const FIELDS = 'key,title,author_name,author_alternative_name,cover_i,number_of_pages_median,first_publish_year,subject,editions,editions.title,editions.cover_i';
// Türkçe baskılar öncelikli; yoksa Open Library sorguya uyan baskıyı döndürür.
const LANG = 'tr';

const GENRE_MATCH = [
  ['Şiir', /poe(try|ms)|şiir/i],
  ['Biyografi', /biograph|autobiograph|memoir/i],
  ['Felsefe', /philosoph/i],
  ['Tarih', /^history$|history,|historical studies/i],
  ['Bilim', /^science|physics|biology|chemistry|astronomy|mathematics/i],
  ['Deneme', /essays?/i],
  ['Roman', /^fiction|novel|fiction,/i],
];

export const coverUrl = (id, size = 'L') => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`;

// ───────────────────────────── Kitapyurdu
// Kitapyurdu'nun açık bir API'si yok; sayfayı telefonda (CORS'suz, yerel HTTP ile) okuyup ayrıştırıyoruz.
// Site düzeni değişirse burası bozulabilir; o durumda Open Library'ye geçilir.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
const KY = 'https://www.kitapyurdu.com';
const HEADERS = { 'Accept-Language': 'tr-TR,tr;q=0.9', Accept: 'text/html,application/xhtml+xml' };
const native = () => Capacitor.isNativePlatform();

// Windows (Electron) sürümünde istekler uygulamanın kendi katmanından yapılır.
const desk = () => (typeof window !== 'undefined' && window.kutuphanemHttp) || null;

async function getHtml(url, signal) {
  if (desk()) {
    const r = await desk().get(url);
    if (r.status !== 200) throw new Error('Kitapyurdu ' + r.status);
    return String(r.data);
  }
  if (native()) {
    const r = await CapacitorHttp.get({ url, headers: HEADERS, connectTimeout: 8000, readTimeout: 8000 });
    if (r.status !== 200) throw new Error('Kitapyurdu ' + r.status);
    return String(r.data);
  }
  const r = await fetch(url, { signal }); // tarayıcıda CORS yüzünden başarısız olur
  if (!r.ok) throw new Error('Kitapyurdu ' + r.status);
  return r.text();
}
const abs = (u) => !u ? '' : u.startsWith('//') ? 'https:' + u : u.startsWith('/') ? KY + u : u;
const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const imgOf = (img) => abs(img && (img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || ''));
const BOOK = /\/kitap\/[^/?#]+\/(\d+)\.html/;

// Sonuç sayfasını sayfa düzenine bağımlı olmadan okur: kitap bağlantısından yukarı çıkıp
// yazar bağlantısını ve kapağı barındıran ilk kutuyu bulur.
export function parseKitapyurduList(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [], seen = new Set();
  doc.querySelectorAll('a[href*="/kitap/"]').forEach(a => {
    const m = (a.getAttribute('href') || '').match(BOOK); if (!m || seen.has(m[1])) return;
    let box = a, found = null;
    for (let i = 0; i < 7 && box.parentElement; i++) {
      box = box.parentElement;
      if (box.querySelector('a[href*="/yazar/"]')) { found = box; break; }
    }
    if (!found) return;
    // Kutu birden çok kitap içeriyorsa yanlış kutudur.
    const ids = new Set([...found.querySelectorAll('a[href*="/kitap/"]')].map(x => (x.getAttribute('href').match(BOOK) || [])[1]).filter(Boolean));
    if (ids.size > 1) return;
    const anchors = [...found.querySelectorAll('a[href*="/kitap/"]')];
    const img = found.querySelector('img');
    const title = clean(anchors.map(x => x.textContent).sort((x, y) => y.length - x.length)[0]) || clean(img && img.getAttribute('alt'));
    if (!title) return;
    seen.add(m[1]);
    out.push({
      id: m[1], url: abs(a.getAttribute('href').split('?')[0]), title,
      author: clean([...found.querySelectorAll('a[href*="/yazar/"]')].map(x => x.textContent).filter(Boolean)[0]),
      publisher: clean((found.querySelector('a[href*="/yayinevi/"]') || {}).textContent),
      thumb: imgOf(img),
    });
  });
  return out;
}

export function parseKitapyurduBook(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (p) => (doc.querySelector(`meta[property="${p}"]`) || {}).content || '';
  const text = doc.body ? doc.body.textContent : '';
  const pages = (text.match(/Sayfa Sayısı:\s*(\d{1,5})/) || [])[1] || '';
  const og = meta('og:image');
  return { pages, cover: abs(og), isbn: (text.match(/ISBN:\s*([0-9Xx-]{10,17})/) || [])[1] || '' };
}

async function searchKitapyurdu(q, signal) {
  let list = [];
  for (const route of ['product/list', 'product/search']) {
    const html = await getHtml(`${KY}/index.php?route=${route}&filter_name=${encodeURIComponent(q)}`, signal);
    list = parseKitapyurduList(html);
    if (list.length) break;
  }
  return list.slice(0, 8).map(b => ({
    key: 'ky' + b.id, source: 'ky', url: b.url, title: b.title, author: b.author,
    publisher: b.publisher, year: '', pages: '', cover: '', thumb: b.thumb, genres: [],
  }));
}

// Seçilen kitabın sayfa sayısını ve kapağını getirir; kapak cihaza kayıtlı küçük bir resme çevrilir
// (çevrimdışı çalışsın ve 3B kitabın üstüne boyanabilsin diye).
export async function loadKitapyurduDetail(r) {
  const d = parseKitapyurduBook(await getHtml(r.url));
  const big = d.cover.replace(/miw:\d+\/mih:\d+/, 'miw:500/mih:500');
  const cover = (await imageToData(big)) || (await imageToData(d.cover)) || (await imageToData(r.thumb)) || '';
  return { pages: d.pages, cover };
}

async function imageToData(url) {
  if (!url) return '';
  try {
    let src;
    if (desk()) {
      const r = await desk().get(url, true);
      if (r.status !== 200 || !r.data) return '';
      src = `data:image/jpeg;base64,${r.data}`;
    } else if (native()) {
      const r = await CapacitorHttp.get({ url, responseType: 'blob', headers: { Accept: 'image/*' }, connectTimeout: 8000, readTimeout: 8000 });
      if (r.status !== 200 || !r.data) return '';
      src = `data:image/jpeg;base64,${r.data}`;
    } else {
      const b = await (await fetch(url)).blob();
      src = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); });
    }
    return await new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        if (img.width < 40) return ok('');
        const sc = Math.min(1, 360 / img.width), c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/jpeg', .85));
      };
      img.onerror = () => ok(''); img.src = src;
    });
  } catch { return ''; }
}

// Önce Kitapyurdu; sonuç yoksa ya da ulaşılamazsa Open Library.
export async function searchBooks(q, { signal } = {}) {
  let note = '';
  try {
    const r = await searchKitapyurdu(q, signal);
    if (r.length) return { results: r, source: 'Kitapyurdu' };
    note = 'Kitapyurdu\'nda sonuç bulunamadı';
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    note = 'Kitapyurdu\'na ulaşılamadı';
    console.warn('Kitapyurdu', e);
  }
  return { results: await searchOpenLibrary(q, { signal }), source: 'Open Library', note };
}

async function searchOpenLibrary(q, { signal } = {}) {
  const url = `${SEARCH}?q=${encodeURIComponent(q)}&limit=10&lang=${LANG}&fields=${FIELDS}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Open Library ${res.status}`);
  const data = await res.json();
  const seen = new Set();
  return (data.docs || []).map(d => {
    // A work's own title is often the original ("Il nome della rosa"); the matched edition carries the translated one.
    const ed = (d.editions && d.editions.docs && d.editions.docs[0]) || {};
    const coverId = ed.cover_i || d.cover_i;
    return {
      key: d.key,
      title: tidy(ed.title || d.title || ''),
      author: latinAuthor(d.author_name || [], d.author_alternative_name || []),
      year: d.first_publish_year || '',
      pages: d.number_of_pages_median || '',
      cover: coverId ? coverUrl(coverId, 'L') : '',
      thumb: coverId ? coverUrl(coverId, 'S') : '',
      genres: guessGenres(d.subject || []),
    };
  }).filter(r => {
    const k = `${r.title.toLowerCase()}|${r.author.toLowerCase()}`;
    if (!r.title || seen.has(k)) return false; seen.add(k); return true;
  }).slice(0, 8);
}

const tidy = (t) => t.replace(/\s+/g, ' ').trim();
const isLatin = (s) => /^[\p{Script=Latin}\p{M}\s.,'’\-()]+$/u.test(s);

// "Фёдор Михайлович Достоевский" → "Fyodor Dostoevsky". Open Library lists dozens of spellings
// (many misspelled), so take a majority vote: the most common first name + the most common surname.
function latinAuthor(names, alts) {
  const main = names[0] || '';
  if (!main || isLatin(main)) return main;
  const clean = alts.map(tidy).filter(a => isLatin(a) && !/[,?]/.test(a) && a !== a.toUpperCase())
    .map(a => a.split(' ')).filter(w => w.length >= 2 && w.length <= 3 && new Set(w).size === w.length && w.every(x => /^\p{Lu}\p{Ll}{2,}$/u.test(x)));
  if (!clean.length) return main;
  const count = (arr) => arr.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const firsts = count(clean.map(w => w[0])), lasts = count(clean.map(w => w[w.length - 1]));
  const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0][0];
  return `${top(firsts)} ${top(lasts)}`;
}

function guessGenres(subjects) {
  const out = [];
  for (const [g, re] of GENRE_MATCH) if (subjects.some(s => re.test(s))) out.push(g);
  if (out.length === 0 && subjects.length) out.push('Kurgu dışı');
  return out.slice(0, 2);
}

// Average colour of a cover, darkened a touch — becomes the book's spine colour.
export function coverColor(src) {
  return new Promise((resolve) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 16;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data; let r = 0, gg = 0, b = 0;
        for (let k = 0; k < d.length; k += 4) { r += d[k]; gg += d[k + 1]; b += d[k + 2]; }
        const n = d.length / 4, hx = (v) => Math.round(v / n * .78).toString(16).padStart(2, '0');
        resolve('#' + hx(r) + hx(gg) + hx(b));
      } catch (e) { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
