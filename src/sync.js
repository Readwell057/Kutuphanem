// Kütüphane verisi: birleştirme (cihazlar arası çakışma çözümü), yedek doğrulama ve
// GitHub Gist ile eşitleme. Kendi GitHub hesabınızdaki gizli bir gist kullanılır; sunucu yok.
//
// Veri biçimi ("lib"):
//   { goal:{n,u}, shelves:{ "0":{name,u} }, books:[{id,slot,u,...}], dead:{ id: u } }
// u = son değişiklik zamanı (ms). Her kayıtta en yeni olan kazanır; silinenler "dead" listesinde tutulur.

export const DESC = 'Kütüphanem verisi (silmeyin)';
const API = 'https://api.github.com';
const DAY = 864e5, MAX_SLOT = 400;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const num = (x) => (Number.isFinite(+x) ? +x : 0);
const str = (x, n = 4000) => (typeof x === 'string' ? x.slice(0, n) : '');

// Dışarıdan (yedek dosyası, gist) gelen veriyi güvenli biçime getirir.
export function cleanLib(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const goal = o.goal && num(o.goal.n) > 0 ? { n: Math.min(120, Math.floor(num(o.goal.n))), u: num(o.goal.u) } : null;
  const shelves = {};
  Object.entries(o.shelves || {}).forEach(([k, v]) => {
    if (/^\d{1,3}$/.test(k) && v && typeof v === 'object') shelves[k] = { name: str(v.name, 60).trim(), u: num(v.u) };
  });
  const books = [];
  (Array.isArray(o.books) ? o.books : []).forEach(b => {
    if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !b.id) return;
    const slot = Math.floor(num(b.slot));
    if (slot < 0 || slot >= MAX_SLOT) return;
    books.push({
      id: b.id.slice(0, 40), slot, u: num(b.u),
      title: str(b.title, 300), author: str(b.author, 300), status: str(b.status, 20) || 'Okunuyor',
      start: str(b.start, 10), end: str(b.end, 10), pages: str(String(b.pages ?? ''), 8), current: str(String(b.current ?? ''), 8),
      rating: Math.max(0, Math.min(5, Math.floor(num(b.rating)))), notes: str(b.notes, 20000),
      tags: (Array.isArray(b.tags) ? b.tags : []).map(t => str(t, 40)).filter(Boolean).slice(0, 12),
      color: /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : '#6b2a22', cover: str(b.cover, 3e6),
      ...(typeof b.olKey === 'string' ? { olKey: b.olKey.slice(0, 60) } : {}),
    });
  });
  const dead = {};
  Object.entries(o.dead || {}).forEach(([k, v]) => { if (typeof k === 'string' && k.length < 41 && num(v) > 0) dead[k] = num(v); });
  return { goal, shelves, books, dead };
}

// a = bu cihaz, b = diğer taraf. Eşit zamanda b kazanır.
export function mergeLibs(a, b, now = Date.now()) {
  const newer = (x, y) => (!x ? y : !y ? x : y.u >= x.u ? y : x);
  const goal = newer(a.goal, b.goal);
  const shelves = {};
  new Set([...Object.keys(a.shelves), ...Object.keys(b.shelves)]).forEach(k => { shelves[k] = newer(a.shelves[k], b.shelves[k]); });

  const dead = { ...a.dead };
  Object.entries(b.dead).forEach(([id, u]) => { dead[id] = Math.max(dead[id] || 0, u); });

  const byId = new Map();
  a.books.forEach(r => byId.set(r.id, r));
  b.books.forEach(r => { const c = byId.get(r.id); if (!c || r.u >= c.u) byId.set(r.id, r); });
  // Silme, aynı kayıttaki en yeni değişiklikten sonra yapıldıysa geçerlidir.
  const alive = [...byId.values()].filter(r => !(dead[r.id] >= r.u));

  // Aynı yeri iki farklı kitap istiyorsa: yeni olan kalır, diğeri ilk boş yere gider.
  const taken = new Map();
  const order = alive.slice().sort((x, y) => y.u - x.u || (x.id < y.id ? -1 : 1));
  const losers = [];
  order.forEach(r => { if (taken.has(r.slot)) losers.push(r); else taken.set(r.slot, r); });
  const books = order.filter(r => taken.get(r.slot) === r);
  losers.sort((x, y) => x.slot - y.slot || (x.id < y.id ? -1 : 1)).forEach(r => {
    let s = 0; while (taken.has(s)) s++;
    const moved = { ...r, slot: s, u: Math.max(now, r.u + 1) };
    taken.set(s, moved); books.push(moved);
  });

  // Eski silme kayıtlarını (90 gün) temizle.
  Object.keys(dead).forEach(id => { if (dead[id] < now - 90 * DAY) delete dead[id]; });
  return { goal, shelves, books: books.sort((x, y) => x.slot - y.slot), dead };
}

// Değişiklik karşılaştırması için kararlı bir anahtar.
export function libKey(lib) {
  return JSON.stringify([
    lib.goal, Object.keys(lib.shelves).sort().map(k => [k, lib.shelves[k]]),
    lib.books.slice().sort((x, y) => (x.id < y.id ? -1 : 1)).map(b => ({ ...b, cover: b.cover && b.cover.startsWith('data:') ? 'd' + b.cover.length : b.cover })),
    Object.keys(lib.dead).sort().map(k => [k, lib.dead[k]]),
  ]);
}

// ───────────────────────────── GitHub Gist
const coverFile = (id) => `k_${id}.txt`;

async function gh(token, path, opts = {}) {
  let r;
  try {
    r = await fetch(API + path, {
      ...opts,
      headers: {
        Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch { throw new Error('İnternete bağlanılamadı'); }
  if (r.ok) return r.json();
  const e = new Error(r.status === 401 ? 'Anahtar geçersiz ya da süresi dolmuş'
    : r.status === 403 || r.status === 429 ? 'GitHub istek sınırına takıldı; biraz sonra tekrar deneyin'
      : r.status === 404 ? 'Gist bulunamadı (anahtarın "gist" izni var mı?)' : 'GitHub hatası ' + r.status);
  e.status = r.status; throw e;
}

async function findGist(token) {
  for (let page = 1; page <= 5; page++) {
    const list = await gh(token, `/gists?per_page=100&page=${page}`);
    const g = list.find(x => x.description === DESC && x.files && x.files['veri.json']);
    if (g) return g.id;
    if (list.length < 100) break;
  }
  return null;
}

async function fileText(f) {
  if (!f) return '';
  if (!f.truncated) return f.content || '';
  const r = await fetch(f.raw_url); if (!r.ok) throw new Error('Dosya okunamadı');
  return r.text();
}

async function readRemote(token, id, localById) {
  const g = await gh(token, `/gists/${id}`);
  const raw = JSON.parse(await fileText(g.files['veri.json']) || '{}');
  const lib = cleanLib(raw);
  const covers = new Map(); // dosya adı → uzunluk
  Object.values(g.files).forEach(f => { if (/^k_.+\.txt$/.test(f.filename)) covers.set(f.filename, f.size); });
  for (const b of lib.books) {
    if (b.cover !== '@') continue;
    const f = g.files[coverFile(b.id)];
    const txt = f ? (await fileText(f)).trim() : '';
    // Dosya henüz yüklenmediyse bu cihazdaki kapak korunur.
    b.cover = txt.startsWith('data:image/') ? txt : (localById.get(b.id)?.cover || '');
  }
  return { lib, covers };
}

const wireBooks = (lib) => lib.books.map(b => (b.cover && b.cover.startsWith('data:') ? { ...b, cover: '@' } : b));
const veri = (lib) => JSON.stringify({ v: 2, goal: lib.goal, shelves: lib.shelves, dead: lib.dead, books: wireBooks(lib) });

async function write(token, id, files) {
  const body = JSON.stringify(id ? { files } : { description: DESC, public: false, files });
  const g = await gh(token, id ? `/gists/${id}` : '/gists', { method: id ? 'PATCH' : 'POST', body });
  return g.id;
}

// local: bu cihazın kütüphanesi. Dönen lib birleştirilmiş sonuçtur.
export async function syncLib({ token, gistId, local }) {
  const localById = new Map(local.books.map(b => [b.id, b]));
  let id = gistId || await findGist(token);
  let remote = null;
  if (id) {
    try { remote = await readRemote(token, id, localById); }
    catch (e) { if (e.status === 404 && gistId) { id = await findGist(token); if (id) remote = await readRemote(token, id, localById); } else throw e; }
  }
  const merged = remote ? mergeLibs(local, remote.lib) : local;

  // Gist'e yazılacaklar
  const files = {};
  const have = remote ? remote.covers : new Map();
  const wanted = new Set();
  merged.books.forEach(b => {
    if (!b.cover || !b.cover.startsWith('data:')) return;
    const n = coverFile(b.id); wanted.add(n);
    if (have.get(n) !== b.cover.length && have.get(n) !== new Blob([b.cover]).size) files[n] = { content: b.cover };
  });
  have.forEach((_, n) => { if (!wanted.has(n)) files[n] = null; });
  const metaChanged = !remote || libKey(merged) !== libKey(remote.lib);
  if (!metaChanged && !Object.keys(files).length) return { lib: merged, gistId: id, wrote: false };

  const names = Object.keys(files);
  if (!id) id = await write(token, null, { 'veri.json': { content: veri(merged) } });
  for (let i = 0; i < names.length; i += 12) {
    const part = {}; names.slice(i, i + 12).forEach(n => { part[n] = files[n]; });
    await write(token, id, part);
  }
  if (metaChanged || !remote) await write(token, id, { 'veri.json': { content: veri(merged) } });
  return { lib: merged, gistId: id, wrote: true };
}
