import http from 'node:http';
import { createLogger } from '@asha/logger';
import { WebSocketServer } from 'ws';
import { assertProductionSecrets, proxyEnv } from './env.js';
import { createGatewayServer } from './gateway-server.js';
import { driveConfig, sweepDrives } from './handlers/file-transfer.js';
import { handleRdGateway } from './handlers/rd-gateway.js';
import { handleTunnel } from './handlers/tunnel.js';
import { handleUpgrade } from './proxy.js';
import { SessionStore } from './session-store.js';

const log = createLogger('proxy');

/** How often the idle ASHA drives are looked for. */
const DRIVE_SWEEP_MS = 10 * 60_000;

async function main(): Promise<void> {
  // Before anything listens: never guard session streams with a published key.
  assertProductionSecrets();

  log.info({ port: proxyEnv.port }, 'Asha connection-proxy starting');

  const store = new SessionStore();
  await store.connect();

  // HTTP server handles both health checks and WebSocket upgrades.
  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      const redisOk = store.isHealthy();
      res.writeHead(redisOk ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: redisOk ? 'ok' : 'degraded', service: 'connection-proxy', redis: redisOk }));
      return;
    }
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ name: '@asha/connection-proxy', version: '0.1.0' }));
      return;
    }
    res.writeHead(404).end();
  });

  // Everything guacd sends the browser is Guacamole's text protocol, so every
  // image region travels as base64 and a flat third of the desktop stream is
  // encoding padding. Deflate takes almost all of that back: base64 spends 8
  // bits on 64 symbols, and a Huffman table recovers the difference even when
  // the underlying bytes are already-compressed JPEG or WebP. On a site whose
  // uplink is the binding constraint, that is the cheapest bandwidth there is.
  //
  // Level 1 on purpose — the win is the symbol table, not match-finding, and the
  // higher levels only cost CPU. `threshold` leaves the small instructions (key,
  // mouse, sync) uncompressed, so nothing is added to the input or
  // frame-acknowledgement path. No context takeover keeps memory flat per
  // connection.
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: {
      threshold: 1024,
      zlibDeflateOptions: { level: 1, memLevel: 8 },
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      concurrencyLimit: 10,
    },
  });

  // The Windows app's own Remote Desktop connection. It arrives encrypted, so
  // there is nothing for deflate to find.
  const tunnels = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16 * 1024 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = req.url ?? '';
    const tunnel = /^\/tunnel\/([a-z0-9]+)$/i.exec(url);
    if (tunnel) {
      tunnels.handleUpgrade(req, socket, head, (ws) => {
        handleTunnel(ws, req, tunnel[1]!, store).catch((e) => {
          log.error({ err: (e as Error).message }, 'Tunnel handler threw');
          ws.close(1011, 'Internal error');
        });
      });
      return;
    }
    if (!url.startsWith('/session/')) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      handleUpgrade(ws, req, store).catch((e) => {
        log.error({ err: (e as Error).message }, 'WebSocket handler threw');
        ws.close(1011, 'Internal error');
      });
    });
  });

  await new Promise<void>((resolve) => httpServer.listen(proxyEnv.port, resolve));

  // Every other Remote Desktop client: mstsc, the Windows App, FreeRDP.
  const gateway = createGatewayServer((ws) => void handleRdGateway(ws, store));
  await new Promise<void>((resolve) => gateway.server.listen(proxyEnv.gatewayPort, resolve));
  log.info({ port: proxyEnv.port, gatewayPort: proxyEnv.gatewayPort }, 'Listening');

  // ASHA drives nobody has used for a while go; a live connection keeps its own
  // fresh (see touchDrive), so this never takes files from someone still there.
  const drives = driveConfig();
  let sweepTimer: ReturnType<typeof setInterval> | undefined;
  if (drives) {
    const sweep = () =>
      void sweepDrives(drives.root, drives.idleMs).then((removed) => {
        if (removed.length > 0) log.info({ count: removed.length }, 'swept idle ASHA drives');
      });
    sweepTimer = setInterval(sweep, DRIVE_SWEEP_MS);
    sweepTimer.unref();
    log.info({ root: drives.root, idleMinutes: drives.idleMs / 60_000 }, 'ASHA drive enabled for RDP sessions');
  }

  const shutdown = async (): Promise<void> => {
    log.info('Shutting down');
    if (sweepTimer) clearInterval(sweepTimer);
    // Tell every live viewer this is a RESTART (1012), not a crash, so the
    // browser distinguishes it and auto-reconnects once the proxy is back —
    // important for the maintenance "restart terminal server" action.
    for (const client of [...wss.clients, ...tunnels.clients, ...gateway.wss.clients]) {
      try {
        client.close(1012, 'Service restarting');
      } catch {
        /* already closing */
      }
    }
    wss.close();
    tunnels.close();
    gateway.wss.close();
    store.quit();
    httpServer.close();
    gateway.server.close();
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
