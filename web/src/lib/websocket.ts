/**
 * WebSocket Client Hook for React
 * Replaces polling with real-time WebSocket connection
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { useSosoStore } from './store';

const EVENT_TYPES = [
  'chat',
  'memory',
  'autonomy',
  'notification',
  'status',
  'pose',
  'break',
  'idea',
];

type EventHandler = (data: unknown) => void;
type Subscriptions = Set<string>;

interface WSMessage {
  type: string;
  data: unknown;
  timestamp: number;
}

export function useWebSocket() {
  const [connected, setConnected] = useState(false);
  const [subscriptions, setSubscriptions] = useState<Subscriptions>(new Set(EVENT_TYPES));
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handlersRef = useRef<Map<string, Set<EventHandler>>>(new Map());
  const reconnectAttempts = useRef(0);
  const maxReconnectAttempts = 10;
  const baseReconnectDelay = 1000;

  // Get WebSocket URL from Vite proxy or direct
  const getWsUrl = useCallback(() => {
    const { protocol, hostname, port } = window.location;
    const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:';
    // Use same host/port as the page (Vite proxies /ws to backend)
    return `${wsProtocol}//${hostname}${port ? `:${port}` : ''}/ws`;
  }, []);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const url = getWsUrl();
    console.log('[WS] Connecting to:', url);

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[WS] Connected');
        setConnected(true);
        reconnectAttempts.current = 0;

        // Subscribe to default events
        const subMsg = JSON.stringify({
          type: 'subscribe',
          payload: { subscriptions: Array.from(subscriptions) }
        });
        ws.send(subMsg);
      };

      ws.onmessage = (event) => {
        try {
          const msg: WSMessage = JSON.parse(event.data);
          const handlers = handlersRef.current.get(msg.type);
          if (handlers) {
            handlers.forEach(h => h(msg.data));
          }

          // Also handle generic events via store
          handleStoreUpdate(msg.type, msg.data);
        } catch (err) {
          console.error('[WS] Message error:', err);
        }
      };

      ws.onclose = () => {
        console.log('[WS] Disconnected');
        setConnected(false);

        // Attempt reconnect with exponential backoff
        if (reconnectAttempts.current < maxReconnectAttempts) {
          const delay = baseReconnectDelay * Math.pow(2, reconnectAttempts.current);
          reconnectAttempts.current++;
          console.log(`[WS] Reconnecting in ${delay}ms (attempt ${reconnectAttempts.current})`);
          reconnectTimeoutRef.current = setTimeout(connect, delay);
        } else {
          console.warn('[WS] Max reconnect attempts reached');
        }
      };

      ws.onerror = (err) => {
        console.error('[WS] Error:', err);
      };
    } catch (err) {
      console.error('[WS] Connection error:', err);
      setTimeout(connect, 5000);
    }
  }, [getWsUrl, subscriptions]);

  const handleStoreUpdate = (type: string, data: unknown) => {
    const store = useSosoStore.getState();

    switch (type) {
      case 'chat':
        // New chat message from another client or server
        if (data && typeof data === 'object' && 'role' in data && 'content' in data) {
          const msg = data as { content: string; mode?: 'text' | 'voice' };
          store.pushAssistantMessage(msg.content, msg.mode);
        }
        break;
      case 'memory':
        store.refreshMemory();
        break;
      case 'autonomy':
        store.refreshStatus();
        break;
      case 'notification':
        if (data && typeof data === 'object' && 'kind' in data && 'title' in data && 'body' in data) {
          const n = data as { kind: string; title: string; body: string };
          store.pushNotification({ kind: n.kind, title: n.title, body: n.body });
        }
        break;
      case 'status':
        store.refreshStatus();
        break;
      case 'pose':
        if (data && typeof data === 'object' && 'pose' in data) {
          store.setPose(data.pose as any);
        }
        break;
      case 'break':
        if (data && typeof data === 'object' && 'active' in data) {
          store.setBreakActive(data.active as boolean);
        }
        break;
      case 'idea':
        store.refreshMemory();
        break;
    }
  };

  // Subscribe to event type with handler
  const subscribe = useCallback((type: string, handler: EventHandler) => {
    if (!handlersRef.current.has(type)) {
      handlersRef.current.set(type, new Set());
    }
    handlersRef.current.get(type)!.add(handler);

    // Subscribe on server
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'subscribe',
        payload: { subscriptions: [type] }
      }));
    }

    setSubscriptions(prev => new Set([...prev, type]));

    return () => {
      unsubscribe(type, handler);
    };
  }, []);

  const unsubscribe = useCallback((type: string, handler: EventHandler) => {
    const handlers = handlersRef.current.get(type);
    if (handlers) {
      handlers.delete(handler);
      if (handlers.size === 0) {
        handlersRef.current.delete(type);
        setSubscriptions(prev => {
          const next = new Set(prev);
          next.delete(type);
          return next;
        });

        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            type: 'unsubscribe',
            payload: { subscriptions: [type] }
          }));
        }
      }
    }
  }, []);

  // Initialize connection
  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  // Expose send function for sending messages
  const send = useCallback((type: string, payload: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, payload }));
    }
  }, []);

  return { connected, subscriptions, connect, send, subscribe, unsubscribe };
}

// Helper to get event types
export { EVENT_TYPES };