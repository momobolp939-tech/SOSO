import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, X } from 'lucide-react';
import { useSosoStore } from '@/lib/store';

const KIND_TONE: Record<string, string> = {
  idea: 'border-neon-500/40 text-neon-400',
  ideas: 'border-neon-500/40 text-neon-400',
  research: 'border-neon-600/40 text-neon-400',
  observation: 'border-neon-600/40 text-neon-400',
  autonomy: 'border-blush/40 text-blush',
  error: 'border-blush/50 text-blush',
  system: 'border-[color:var(--text-faint)] text-[color:var(--text-dim)]',
};

export function NotificationTray() {
  const notifications = useSosoStore((s) => s.notifications);
  const dismiss = useSosoStore((s) => s.dismissNotification);
  const seenRef = useRef<number>(0);

  useEffect(() => {
    if (notifications.length === seenRef.current) return;
    const fresh = notifications.slice(0, Math.max(0, notifications.length - seenRef.current));
    seenRef.current = notifications.length;

    for (const notification of fresh) {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') continue;
      try {
        new Notification(notification.title, {
          body: notification.body,
          tag: notification.id,
          icon: '/soso-icon.png',
        });
      } catch {
        /* browser blocked it */
      }
    }
  }, [notifications]);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[300px] pointer-events-none pb-[env(safe-area-inset-bottom)]">
      <AnimatePresence initial={false}>
        {notifications.slice(0, 4).map((notification) => (
          <motion.div
            key={notification.id}
            layout
            initial={{ opacity: 0, x: 40, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className={`neon-panel-strong pointer-events-auto p-3 pr-8 relative border ${KIND_TONE[notification.kind] ?? KIND_TONE.system}`}
          >
            <div className="flex items-start gap-2">
              <Bell size={13} className="mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[12px] font-bold leading-snug">{notification.title}</p>
                {notification.body && (
                  <p className="text-[11px] text-[color:var(--text-dim)] mt-0.5 line-clamp-3">
                    {notification.body}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={() => dismiss(notification.id)}
              className="absolute top-2 right-2 p-1 rounded-md text-[color:var(--text-faint)] hover:text-neon-400 transition-colors"
              aria-label="Dismiss"
            >
              <X size={12} />
            </button>
            {/* it fades away on its own — this shows how long is left */}
            <motion.div
              className="absolute bottom-0 left-0 h-0.5 bg-neon-500/60 rounded-b"
              initial={{ width: '100%' }}
              animate={{ width: '0%' }}
              transition={{
                duration: notification.kind === 'error' ? 14 : 7,
                ease: 'linear',
              }}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
