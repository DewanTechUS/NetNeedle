// Optional: your own speed-test server as a Cloudflare Worker.
// Deploy with `npx wrangler deploy` from this folder (see docs/PUBLISHING.md),
// then point web/config.js at https://<your-worker>/down and /up.
//
//   GET  /down?bytes=N   → N bytes of zeros (max 100 MB)
//   POST /up             → reads and discards the body

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Max-Age': '86400',
  'Timing-Allow-Origin': '*',
  'Cache-Control': 'no-store',
};
const CHUNK = new Uint8Array(64 * 1024);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === '/down' && request.method === 'GET') {
      const bytes = Math.min(Math.max(0, Number(url.searchParams.get('bytes')) || 0), 100e6);
      let left = bytes;
      const body = new ReadableStream({
        pull(ctrl) {
          if (left <= 0) return ctrl.close();
          const n = Math.min(left, CHUNK.length);
          ctrl.enqueue(n === CHUNK.length ? CHUNK : CHUNK.subarray(0, n));
          left -= n;
        },
      });
      return new Response(body, {
        headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes) },
      });
    }

    if (url.pathname === '/up' && request.method === 'POST') {
      let received = 0;
      if (request.body) for await (const part of request.body) received += part.byteLength;
      return new Response(JSON.stringify({ received }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    return new Response('NetNeedle speed server', { headers: CORS });
  },
};
