import http from 'node:http';
import net from 'node:net';
import { createLogger } from '@asha/logger';
import { type WebSocket, WebSocketServer } from 'ws';

const log = createLogger('proxy:gateway');

/** The one path every client uses; it cannot be configured there. */
const PATH = /^\/remoteDesktopGateway(?:[/?]|$)/i;
const METHOD = Buffer.from('RDG_OUT_DATA ');
const GET = Buffer.from('GET ');
/** How long a client may take to say what it wants. */
const HEAD_MS = 10_000;

/**
 * Remote Desktop clients open their WebSocket with a method of their own, and
 * Node's HTTP parser turns down every method it does not know. So the first
 * bytes are read here and the method is swapped for GET. What follows is
 * ordinary HTTP again and goes the ordinary way.
 *
 * It needs a port of its own: behind a reverse proxy that reuses connections,
 * such a request could be the second one on a socket we no longer look at.
 */
export function createGatewayServer(onClient: (ws: WebSocket) => void): { server: net.Server; wss: WebSocketServer } {
  // The desktop arrives encrypted, there is nothing for deflate to find.
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 * 1024 });

  const parser = http.createServer((req, res) => {
    // Clients from before Windows 8.1 spread a connection over two requests,
    // which would have to meet in the same replica. They get a clear answer.
    const known = PATH.test(req.url ?? '');
    if (known) log.warn('Remote Desktop client without WebSocket turned away');
    res.writeHead(known ? 426 : 404, { Connection: 'close', ...(known ? { Upgrade: 'websocket' } : {}) }).end();
  });
  parser.on('upgrade', (req, socket, head) => {
    if (!PATH.test(req.url ?? '')) return socket.destroy();
    wss.handleUpgrade(req, socket, head, onClient);
  });

  const server = net.createServer((socket) => {
    socket.on('error', () => socket.destroy());
    // ws switches this off again once the connection is up.
    socket.setTimeout(HEAD_MS, () => socket.destroy());
    let start: Buffer = Buffer.alloc(0);
    const look = (chunk: Buffer) => {
      start = Buffer.concat([start, chunk]);
      if (start.length < METHOD.length && METHOD.subarray(0, start.length).equals(start)) return;
      socket.off('data', look);
      socket.pause();
      const ours = start.subarray(0, METHOD.length).equals(METHOD);
      socket.unshift(ours ? Buffer.concat([GET, start.subarray(METHOD.length)]) : start);
      parser.emit('connection', socket);
      socket.resume();
    };
    socket.on('data', look);
  });
  return { server, wss };
}
