/**
 * WebSocket Server for Real-time Updates
 * Replaces polling with persistent connections
 */

import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.js';

const wss = new WebSocketServer({ noServer: true });

// Track connected clients with their subscriptions
const clients = new Map(); // ws -> { subscriptions: Set, userId: string }

// Event types that can be subscribed to
const EVENT_TYPES = [
  'chat',           // New chat messages
  'memory',         // Memory changes (facts, observations, ideas, research)
  'autonomy',       // Autonomy status updates
  'notification',   // Toast notifications
  'status',         // General status (brain, power, etc.)
  'pose',           // Bot pose/animation
  'break',          // Break start/end
  'idea',           // New ideas filed
];

/** Broadcast an event to all subscribed clients */
export function broadcast(eventType, data) {
  if (!EVENT_TYPES.includes(eventType)) {
    console.warn(`[WS] Unknown event type: ${eventType}`);
    return;
  }

  const message = JSON.stringify({ type: eventType, data, timestamp: Date.now() });
  let sent = 0;

  for (const [ws, client] of clients) {
    if (ws.readyState === WebSocket.OPEN && client.subscriptions.has(eventType)) {
      try {
        ws.send(message);
        sent++;
      } catch (err) {
        console.error(`[WS] Send error:`, err.message);
      }
    }
  }

  if (sent > 0) {
    console.log(`[WS] Broadcast ${eventType} to ${sent} clients`);
  }
}

/** Broadcast to a specific client */
export function sendToClient(ws, eventType, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: eventType, data, timestamp: Date.now() }));
  }
}

/** Handle incoming WebSocket messages */
function handleMessage(ws, message) {
  try {
    const { type, payload } = JSON.parse(message);

    switch (type) {
      case 'subscribe': {
        // Client wants to subscribe to event types
        const subscriptions = new Set(payload?.subscriptions || []);
        // Validate subscriptions
        const valid = [...subscriptions].filter(s => EVENT_TYPES.includes(s));
        clients.set(ws, { subscriptions: new Set(valid), userId: payload?.userId });
        console.log(`[WS] Client subscribed to: ${valid.join(', ')}`);
        sendToClient(ws, 'subscribed', { subscriptions: valid });
        break;
      }

      case 'unsubscribe': {
        const client = clients.get(ws);
        if (client) {
          const toRemove = payload?.subscriptions || [];
          for (const s of toRemove) client.subscriptions.delete(s);
          sendToClient(ws, 'unsubscribed', { subscriptions: toRemove });
        }
        break;
      }

      case 'ping': {
        sendToClient(ws, 'pong', { timestamp: Date.now() });
        break;
      }

      case 'chat': {
        // Client sends a chat message - forward to chat handler
        broadcast('chat:incoming', payload);
        break;
      }

      default:
        console.warn(`[WS] Unknown message type: ${type}`);
    }
  } catch (err) {
    console.error(`[WS] Message parse error:`, err.message);
  }
}

/** Initialize WebSocket server on existing HTTP server */
export function initWebSocketServer(server) {
  server.on('upgrade', (request, socket, head) => {
    // Optional: authenticate via token in query string
    // const url = new URL(request.url, `http://${request.headers.host}`);
    // const token = url.searchParams.get('token');

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    console.log(`[WS] New connection from ${request.socket.remoteAddress}`);
    
    // Default subscriptions
    clients.set(ws, { subscriptions: new Set(EVENT_TYPES), userId: null });

    ws.on('message', (data) => handleMessage(ws, data.toString()));

    ws.on('close', () => {
      clients.delete(ws);
      console.log(`[WS] Client disconnected (${clients.size} remaining)`);
    });

    ws.on('error', (err) => {
      console.error(`[WS] Error:`, err.message);
      clients.delete(ws);
    });

    // Send welcome message
    sendToClient(ws, 'connected', {
      eventTypes: EVENT_TYPES,
      serverTime: Date.now(),
    });
  });

  // Heartbeat to detect dead connections
  const heartbeatInterval = setInterval(() => {
    for (const [ws, client] of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
        // If no pong within 30s, terminate
        ws.isAlive = false;
        ws.on('pong', () => { ws.isAlive = true; });
      }
    }
    
    // Clean up dead connections
    for (const [ws, client] of clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        clients.delete(ws);
      }
    }
  }, 30_000);

  wss.on('close', () => clearInterval(heartbeatInterval));

  console.log('[WS] WebSocket server initialized');
  return wss;
}

export function getConnectedClients() {
  return clients.size;
}

export function getClientSubscriptions(ws) {
  return clients.get(ws)?.subscriptions;
}