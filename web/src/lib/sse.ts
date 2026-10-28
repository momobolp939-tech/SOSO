const BASE = (import.meta.env.VITE_API_BASE as string) || '';

type Handler = (data: unknown) => void;

/**
 * Live event stream from the Soso backend. Ideas, notifications, research
 * results and status changes arrive here in real time.
 */
export function connectEvents(handlers: Record<string, Handler>): EventSource {
  const source = new EventSource(`${BASE}/api/events`);

  for (const [event, handler] of Object.entries(handlers)) {
    source.addEventListener(event, (raw) => {
      try {
        const message = raw as MessageEvent;
        handler(JSON.parse(message.data));
      } catch {
        /* malformed frame — ignore */
      }
    });
  }

  // The stream itself can fail — and the operator should know, rather than
  // watching a panel that quietly stops updating.
  source.addEventListener('error', () => {
    if (source.readyState === EventSource.CLOSED) {
      handlers.error?.({
        source: 'live events',
        message: 'The connection to Soso was lost.',
        hint: 'Check the server is still running, then reload the page.',
      });
    }
  });

  return source;
}
