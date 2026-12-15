/**
 * A stand-in for an S3-compatible object store (Cloudflare R2), small
 * enough to read: one bucket, kept in memory, speaking just the calls the
 * storage driver makes. It lets the tests exercise the real driver and the
 * real AWS client without an account or the network.
 */
import http from 'node:http';
import { createHash } from 'node:crypto';

export async function startFakeS3({ bucket = 'reelmind-test', accessKeyId = 'test-key' } = {}) {
  const objects = new Map(); // object name -> { body, type, etag, modified }
  const requests = [];

  const server = http.createServer(async (req, res) => {
    const [, gotBucket, ...rest] = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/');
    const name = rest.join('/');
    requests.push(`${req.method} ${name || '(bucket)'}`);

    // Signed requests name the access key; anything else is refused, as R2 would.
    if (!(req.headers.authorization ?? '').includes(`Credential=${accessKeyId}/`)) return res.writeHead(403).end();
    if (gotBucket !== bucket) return res.writeHead(404).end();
    if (!name) return res.writeHead(req.method === 'HEAD' ? 200 : 405).end();

    if (req.method === 'PUT') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const etag = `"${createHash('md5').update(body).digest('hex')}"`;
      objects.set(name, { body, type: req.headers['content-type'], etag, modified: new Date() });
      return res.writeHead(200, { ETag: etag }).end();
    }
    if (req.method === 'DELETE') {
      objects.delete(name);
      return res.writeHead(204).end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();

    const object = objects.get(name);
    if (!object) {
      return res.writeHead(404, { 'Content-Type': 'application/xml' })
        .end('<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>not found</Message></Error>');
    }
    if (req.headers['if-none-match'] === object.etag) return res.writeHead(304, { ETag: object.etag }).end();

    const size = object.body.length;
    const headers = {
      'Content-Type': object.type ?? 'application/octet-stream',
      ETag: object.etag,
      'Last-Modified': object.modified.toUTCString(),
      'Accept-Ranges': 'bytes',
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (!range || (range[1] === '' && range[2] === '')) {
      return res.writeHead(200, { ...headers, 'Content-Length': size }).end(req.method === 'HEAD' ? undefined : object.body);
    }
    // "a-b", "a-" or "-n" (the last n bytes).
    const start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
    const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (start >= size || start > end) {
      return res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Content-Type': 'application/xml' })
        .end('<?xml version="1.0"?><Error><Code>InvalidRange</Code><Message>range</Message></Error>');
    }
    const part = object.body.subarray(start, end + 1);
    return res.writeHead(206, { ...headers, 'Content-Length': part.length, 'Content-Range': `bytes ${start}-${end}/${size}` })
      .end(req.method === 'HEAD' ? undefined : part);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;

  return {
    endpoint, bucket, objects, requests,
    /** The .env settings that point a server at this store. */
    env: {
      STORAGE_DRIVER: 'r2',
      R2_ENDPOINT: endpoint,
      R2_BUCKET: bucket,
      R2_ACCESS_KEY_ID: accessKeyId,
      R2_SECRET_ACCESS_KEY: 'test-secret',
    },
    stop: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}
