// Keeps everything in this device's own storage. Nothing here talks to a server.
{
const open = new Promise((ok, no) => {
  const r = indexedDB.open('spending', 1); // the app's first name: changing it would lose what people have saved
  r.onupgradeneeded = () => r.result.createObjectStore('docs');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (mode, fn) => { const db = await open; return new Promise((ok, no) => { const t = db.transaction('docs', mode), out = fn(t.objectStore('docs')); t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => no(t.error); }); };
const listeners = [], meta = {fromCache: false, hasPendingWrites: false};
const all = async () => { const db = await open; return new Promise((ok, no) => { const o = {}, c = db.transaction('docs').objectStore('docs').openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return ok(o); o[x.key] = x.value; x.continue(); }; c.onerror = () => no(c.error); }); };
const tell = async () => { const docs = await all(); for (const f of listeners) f(docs); };
const put = async (pairs) => { await run('readwrite', (s) => { for (const [k, v] of pairs) s.put(v, k); }); await tell(); };
const listen = (f, no) => { listeners.push(f); all().then(f, no); };
const snap = (docs, k) => ({id: k.split('/').pop(), exists: k in docs, data: () => docs[k], metadata: meta});
const api = {
  collection: (c) => ({onSnapshot: (next, no) => listen((docs) => { const d = Object.keys(docs).filter((k) => k.startsWith(c + '/')).map((k) => snap(docs, k)); next({docs: d, empty: !d.length, size: d.length, metadata: meta}); }, no)}),
  doc: (k) => ({set: (v) => put([[k, v]]), delete: async () => { await run('readwrite', (s) => { s.delete(k); }); await tell(); }, onSnapshot: (next, no) => listen((docs) => next(snap(docs, k)), no)}),
};
window.localDocs = all; window.localPut = put;
window.claude = {use: async (name) => name === 'db' ? open.then(() => api, () => null) : null};
navigator.storage?.persist?.().catch(() => {});
// An installed copy looks for a new version each time it is opened, and restarts into it unless something is unsaved.
if ('serviceWorker' in navigator) {
  const old = !!navigator.serviceWorker.controller; let fresh = false;
  const restart = () => { if (fresh && !window.appBusy?.()) { fresh = false; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (old) { fresh = true; restart(); } });
  navigator.serviceWorker.register('sw.js').then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) { restart(); r.update().catch(() => {}); } })).catch(() => {});
}
}
