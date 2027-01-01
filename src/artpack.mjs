/* A couple of dozen pictures in one answer.

   Every bubble's picture goes through /api/img, and every /api/img is one of
   the 100,000 Worker requests a day the whole account has. Measured
   2027-01-01: a first visit made about 120 requests and 116 of them were
   pictures, so some 700 new visitors in a day would have switched the site
   off for everybody. A page now sends the pictures it is missing, 24 at a
   time, and gets them back in one stream, each as soon as it is here.

   The links are the ones the feed signed (api.mjs checks each), so this can
   fetch nothing /api/img could not.

   One invocation may make 50 outside calls, and the edge cache counts. So
   every picture is looked for in the cache first, what is missing is fetched
   while there is room, and the rest is answered LATER: the page asks again,
   and by then most of them are in the cache.

   A frame: index, code, length of the type (a byte each), length of the
   picture (four bytes, big end first), the type, the picture. */
export const PACK_MAX = 24;
export const PACK_CALLS = 46;
export const ART = { OK: 1, NONE: 2, LATER: 3 };
const PACK_MS = 12_000, AT_ONCE = 6;

export function frame(i, code, type = '', body = new Uint8Array(0)) {
  const t = new TextEncoder().encode(type.slice(0, 60)), out = new Uint8Array(7 + t.length + body.length);
  out[0] = i; out[1] = code; out[2] = t.length;
  new DataView(out.buffer).setUint32(3, body.length);
  out.set(t, 7); out.set(body, 7 + t.length);
  return out;
}

/* `want`: the pictures' own addresses. `look(url)`: the cache only, one call.
   `get(url, spend)`: from its host; `spend()` says whether one more call fits. */
export function artPack(want, { look, get, calls = PACK_CALLS, ms = PACK_MS } = {}) {
  const list = want.slice(0, PACK_MAX);
  let left = calls - (look ? list.length : 0);
  const spend = (n = 1) => (left >= n ? ((left -= n), true) : false);
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), sent = new Set();
  let shut = false;
  const put = async (i, code, type, body) => {
    if (shut || sent.has(i)) return;
    sent.add(i);
    await w.write(frame(i, code, type, body)).catch(() => { shut = true; });
  };
  const give = async (i, r) => put(i, ART.OK, r.headers.get('content-type') || '', new Uint8Array(await r.arrayBuffer()));
  const each = (items, fn) => {
    const q = [...items];
    return Promise.all(Array.from({ length: AT_ONCE }, async () => { while (q.length) await fn(q.shift()); }));
  };
  const done = (async () => {
    const miss = [];
    const work = (async () => {
      await each(list.entries(), async ([i, u]) => {
        const hit = look ? await look(u).catch(() => null) : null;
        if (hit) await give(i, hit).catch(() => miss.push([i, u])); else miss.push([i, u]);
      });
      await each(miss, async ([i, u]) => {
        /* two for a picture: one to fetch it, one to keep it */
        if (!spend(2)) return put(i, ART.LATER);
        const r = await get(u, spend).catch(() => null);
        if (r && r.ok) await give(i, r).catch(() => put(i, ART.LATER)); else await put(i, ART.NONE);
      });
    })();
    let tid;
    await Promise.race([work, new Promise(ok => { tid = setTimeout(ok, ms); })]);
    clearTimeout(tid);
    /* too slow for this answer: the page asks for it again */
    for (const i of list.keys()) await put(i, ART.LATER);
    shut = true;
    await w.close().catch(() => {});
  })();
  return { stream: readable, done };
}

/* The page's half, kept here so one test reads what the other wrote:
   public/index.html carries the same few lines. */
export function readFrames(buf, on) {
  let at = 0;
  while (buf.length - at >= 7) {
    const tl = buf[at + 2], len = new DataView(buf.buffer, buf.byteOffset + at + 3, 4).getUint32(0), end = at + 7 + tl + len;
    if (buf.length < end) break;
    on(buf[at], buf[at + 1], new TextDecoder().decode(buf.subarray(at + 7, at + 7 + tl)), buf.slice(at + 7 + tl, end));
    at = end;
  }
  return buf.subarray(at);
}
