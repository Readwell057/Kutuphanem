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

export async function searchBooks(q, { signal } = {}) {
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
