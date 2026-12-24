// Where projects are kept on this device: IndexedDB, which has room for as many as the disk allows.
// (They used to be in localStorage, which holds about 5 MB for the whole site; store.js moves those over.)
// A database of its own, not a new version of the media one: an old tab left open would block that upgrade.
// Two stores, always written together: 'index' has the small entry the lists need, 'data' the project as JSON.
const NAME = 'zhorts.projects';

let db = null, opening = null;
export function open() {
  if (db) return Promise.resolve(db);
  return (opening ||= new Promise((res, rej) => {
    setTimeout(() => rej(new Error('Project storage did not open in time')), 5000); // never keep the whole site waiting
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('index', { keyPath: 'id' }); r.result.createObjectStore('data'); };
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const d = db = r.result, forget = () => { if (db === d) db = null; };
      d.onclose = forget;
      d.onversionchange = () => { d.close(); forget(); };
      res(d);
    };
  }).finally(() => { opening = null; }));
}

// Runs fn(index, data) in one transaction; resolves with fn's result once it is really on disk.
// While the database is open the transaction starts at once, so calls take effect in the order they are made.
async function run(mode, fn) {
  try { return await once(mode, fn); }
  catch (e) { if (!['UnknownError', 'InvalidStateError'].includes(e?.name)) throw e; db = null; return once(mode, fn); } // lost while the phone slept
}
async function once(mode, fn) {
  let t;
  try { t = (db || await open()).transaction(['index', 'data'], mode); }
  catch (e) {
    if (!db) throw e;
    db = null; // the browser dropped the connection: open it again, once
    t = (await open()).transaction(['index', 'data'], mode);
  }
  return new Promise((res, rej) => {
    let out;
    t.oncomplete = () => res(out?.());
    t.onabort = () => rej(t.error || new Error('Project storage failed')); // also how "disk full" is reported
    out = fn(t.objectStore('index'), t.objectStore('data'));
  });
}

export const entries = () => run('readonly', ix => { const r = ix.getAll(); return () => r.result; });
export const read = id => run('readonly', (ix, data) => { const r = data.get(id); return () => r.result; });
export const remove = id => run('readwrite', (ix, data) => { ix.delete(id); data.delete(id); });
// Resolves with the entry that is kept: with unlessNewer, a newer copy already there is left alone.
export const write = (entry, json, { unlessNewer = false } = {}) => run('readwrite', (ix, data) => {
  let kept = entry;
  const put = () => { ix.put(entry); data.put(json, entry.id); };
  if (!unlessNewer) put();
  else { const r = ix.get(entry.id); r.onsuccess = () => { if ((r.result?.updatedAt || 0) > (entry.updatedAt || 0)) kept = r.result; else put(); }; }
  return () => kept;
});
