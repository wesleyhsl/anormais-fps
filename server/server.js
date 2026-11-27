// Servidor HTTP (arquivos do jogo) + WebSocket (multiplayer) na mesma porta.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game } from './game.js';
import { TICK_MS } from '../shared/weapons.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOUNTS = [
  ['/shared/', path.join(ROOT, 'shared')],
  ['/vendor/three/', path.join(ROOT, 'node_modules', 'three')],
  ['/', path.join(ROOT, 'client')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

function resolveFile(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (p.includes('\0')) return null;
  if (p === '/') p = '/index.html';
  for (const [prefix, dir] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    const full = path.resolve(dir, '.' + p.slice(prefix.length - 1));
    if (full !== dir && !full.startsWith(dir + path.sep)) return null; // bloqueia ../
    return full;
  }
  return null;
}

export function startServer({ port = Number(process.env.PORT) || 3000, seed = Number(process.env.SEED) || 1337, bots = 6, quiet = false, startWeapons } = {}) {
  const game = new Game({ seed, bots, ...(startWeapons ? { startWeapons } : {}) });
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, players: game.humanCount() }));
      return;
    }
    const file = resolveFile(req.url);
    if (!file) {
      res.writeHead(400).end('bad path');
      return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  });

  const wss = new WebSocketServer({ server, maxPayload: 4096 });
  wss.on('connection', (ws) => {
    let entity = null;
    let msgCount = 0;
    let windowStart = Date.now();
    const send = (msg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        msgCount = 0;
      }
      if (++msgCount > 120) return; // limite anti-flood
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!entity) {
        if (msg && msg.t === 'join') {
          entity = game.addPlayer(msg.name, send, now);
          if (!entity) {
            send({ t: 'full' });
            ws.close();
          } else if (!quiet) console.log(`[+] ${entity.name} entrou (${game.humanCount()} online)`);
        }
        return;
      }
      game.handle(entity.id, msg, now);
    });
    ws.on('close', () => {
      if (entity) {
        game.removePlayer(entity.id, Date.now());
        if (!quiet) console.log(`[-] ${entity.name} saiu (${game.humanCount()} online)`);
      }
    });
    ws.on('error', () => {});
  });

  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    try {
      game.tick(now, dt);
    } catch (err) {
      console.error('tick error', err);
    }
  }, TICK_MS);

  wss.on('error', () => {});
  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      clearInterval(timer);
      if (err.code === 'EADDRINUSE') {
        console.error(`\nA porta ${port} já está em uso (provavelmente um servidor antigo do jogo ainda aberto).`);
        console.error(`Feche a outra janela do servidor, ou rode: Stop-Process -Id (Get-NetTCPConnection -LocalPort ${port} -State Listen).OwningProcess\n`);
        process.exitCode = 1;
      }
      reject(err);
    });
    server.listen(port, () => {
      const actual = server.address().port;
      if (!quiet) console.log(`Anormais FPS rodando em http://localhost:${actual}`);
      resolve({
        port: actual,
        game,
        close: () => new Promise((r) => {
          clearInterval(timer);
          for (const c of wss.clients) c.terminate();
          wss.close();
          server.close(() => r());
        }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().catch(() => {});
}
