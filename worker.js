// Serves the .mp4 files in parts. Safari (iPhone, iPad, Mac) needs this to play video,
// and Cloudflare's static hosting does not do it by itself. Everything else is passed through.

const single = /^bytes=(\d*)-(\d*)$/;

export default {
  async fetch(request, env) {
    const isVideo = new URL(request.url).pathname.endsWith('.mp4');
    if (!isVideo || (request.method !== 'GET' && request.method !== 'HEAD')) return env.ASSETS.fetch(request);

    const range = single.exec(request.headers.get('Range') || '');
    if (!range || (!range[1] && !range[2])) {
      const full = await env.ASSETS.fetch(request);
      const headers = new Headers(full.headers);
      if (full.status === 200) headers.set('Accept-Ranges', 'bytes');
      return new Response(full.body, { status: full.status, statusText: full.statusText, headers });
    }

    const asset = await env.ASSETS.fetch(new Request(request.url));
    if (asset.status !== 200) return asset;

    const headers = new Headers(asset.headers);
    headers.set('Accept-Ranges', 'bytes');

    // If the browser's copy is out of date, send the whole file again.
    const ifRange = request.headers.get('If-Range');
    const etag = (headers.get('ETag') || '').replace(/^W\//, '');
    if (ifRange && ifRange.replace(/^W\//, '') !== etag) {
      return new Response(request.method === 'HEAD' ? null : asset.body, { status: 200, headers });
    }

    const data = await asset.arrayBuffer();
    const size = data.byteLength;
    let start, end;
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(size - Number(range[2]), 0);
      end = size - 1;
    }
    if (start > end || start >= size) {
      headers.set('Content-Range', `bytes */${size}`);
      headers.delete('Content-Length');
      return new Response(null, { status: 416, headers });
    }

    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    const body = request.method === 'HEAD' ? null : data.slice(start, end + 1);
    return new Response(body, { status: 206, headers });
  },
};
