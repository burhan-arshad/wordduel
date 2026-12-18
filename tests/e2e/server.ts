// Local end-to-end server: runs the REAL Worker + GameRoom code on Node (D1 on node:sqlite, DO runtime faked)
// and serves public/ like Workers Static Assets. Used only for browser tests; not part of the deployed app.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createEnv, worker, type FakeSocket } from '../helpers/harness';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, '..', '..', 'public');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.json': 'application/json', '.png': 'image/png',
};

export async function startServer(port = 0) {
  const env = createEnv();
  const wss = new WebSocketServer({ noServer: true });
  const toRequest = (req: http.IncomingMessage, body?: Buffer) => {
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    headers.set('cf-connecting-ip', String(req.socket.remoteAddress || '127.0.0.1').replace('::ffff:', '') + ':' + (env.ip) + ':' + req.socket.remotePort);
    return new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: body && body.length ? body : undefined });
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, 'http://x');
      if (url.pathname.startsWith('/api/')) {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const r = await worker.fetch(toRequest(req, Buffer.concat(chunks)), env as any);
        const out: Record<string, string | string[]> = {};
        r.headers.forEach((v, k) => { out[k] = v; });
        const cookies = (r.headers as any).getSetCookie?.() as string[] | undefined;
        if (cookies?.length) out['set-cookie'] = cookies;
        res.writeHead(r.status, out);
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      if (path.endsWith('/')) path += 'index.html';
      let file = join(PUBLIC, path);
      try {
        if ((await stat(file)).isDirectory()) { res.writeHead(301, { Location: url.pathname + '/' }); res.end(); return; }
      } catch { /* fallthrough to 404 */ }
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });

  server.on('upgrade', async (req, socket, head) => {
    const m = req.url?.match(/^\/ws\/([A-Za-z0-9]{6})$/);
    if (!m) { socket.destroy(); return; }
    const r = await worker.fetch(toRequest(req), env as any);
    if (r.status !== 101) { socket.write(`HTTP/1.1 ${r.status} Error\r\n\r\n`); socket.destroy(); return; }
    const client = (r as any).webSocket as FakeSocket;
    wss.handleUpgrade(req, socket, head, (ws) => {
      client.onSend = (data) => { if (ws.readyState === 1) ws.send(data); };
      client.onClose = (code, reason) => { try { ws.close(code && code >= 1000 && code < 5000 && code !== 1006 ? code : 1000, reason); } catch { /* ignore */ } };
      ws.on('message', (d) => { if (!client.closed) client.send(d.toString()); });
      ws.on('close', () => { if (!client.closed) client.close(1000, 'client gone'); });
      // flush anything queued before the bridge attached
      for (const m of client.inbox.splice(0)) ws.send(JSON.stringify(m));
    });
  });

  // Durable Object alarms (hint expiry, idle cleanup) for the fake runtime
  const alarmTimer = setInterval(async () => {
    env.hub.pending.length = 0;
    for (const [id, at] of env.alarms) {
      if (at && at <= Date.now()) { env.alarms.set(id, null); try { await env.rooms.get(id)?.alarm(); } catch (e) { console.error('alarm', e); } }
    }
  }, 500);

  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  const addr = server.address() as { port: number };
  return { env, port: addr.port, url: `http://127.0.0.1:${addr.port}`, close: () => { clearInterval(alarmTimer); server.close(); wss.close(); } };
}

if (process.argv[1] && process.argv[1].endsWith('server.ts')) {
  const s = await startServer(Number(process.env.PORT || 8788));
  console.log(`WordDuel e2e server on ${s.url} (admin: admin / ${s.env.ADMIN_PASSWORD})`);
}
