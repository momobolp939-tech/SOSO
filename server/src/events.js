import { EventEmitter } from 'node:events';
import { broadcast as wsBroadcast } from './websocket.js';

/**
 * Tiny pub/sub used to push live events (ideas, notifications, research,
 * observations) to every connected browser over SSE and WebSocket.
 */
export const bus = new EventEmitter();
bus.setMaxListeners(200);

const clients = new Set();

export function addClient(res) {
  clients.add(res);
  return () => clients.delete(res);
}

export function clientCount() {
  return clients.size;
}

export function broadcast(type, payload = {}) {
  // Send via SSE
  const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
  
  // Send via WebSocket
  wsBroadcast(type, payload);
  
  bus.emit(type, payload);
}
