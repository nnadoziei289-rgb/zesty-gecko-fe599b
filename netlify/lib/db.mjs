/* A thin layer over Netlify Blobs. Every record is its own key. "putNew" and "putIf" are the
   atomic conditional writes Netlify provides (onlyIfNew / onlyIfMatch), which is what keeps the
   20-slot limit and duplicate protection correct when two people act at the same moment. */
export function createDb(store) {
  return {
    async get(key) {
      const r = await store.getWithMetadata(key, { type: "json" });
      return r ? { data: r.data, etag: r.etag } : null;
    },
    async putNew(key, value) { const r = await store.setJSON(key, value, { onlyIfNew: true }); return !!(r && r.modified); },
    async putIf(key, value, etag) { const r = await store.setJSON(key, value, { onlyIfMatch: etag }); return !!(r && r.modified); },
    async put(key, value) { await store.setJSON(key, value); },
    async remove(key) { await store.delete(key); },
    async list(prefix) { const { blobs } = await store.list({ prefix }); return blobs.map((b) => b.key); }
  };
}
