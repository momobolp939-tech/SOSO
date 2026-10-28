import { Sun, Moon } from 'lucide-react';
import { useSosoStore } from '@/lib/store';

export function ThemeToggle() {
  const theme = useSosoStore((s) => s.theme);
  const setTheme = useSosoStore((s) => s.setTheme);

  const toggleTheme = () => {
    setTheme(theme === 'cyan' ? 'white' : 'cyan');
  };

  return (
    <button
      onClick={toggleTheme}
      className="btn relative px-2 py-1.5 shrink-0"
      title={`Switch to ${theme === 'cyan' ? 'White' : 'Cyan'} theme`}
      style={{
        transition: 'all 0.3s ease',
      }}
    >
      <span className="flex items-center justify-center">
        {theme === 'cyan' ? (
          <Sun size={13} className="text-pink-500" strokeWidth={2} />
        ) : (
          <Moon size={13} className="text-green-400" strokeWidth={2} />
        )}
      </span>
      <span className="hidden sm:inline text-[9px] font-mono">
        {theme === 'cyan' ? '☀' : '☾'}
      </span>
      <span
        className="absolute -top-1 -right-1 w-2 h-2 rounded-full transition-all"
        style={{
          background: theme === 'cyan' ? '#ff69b4' : '#00ff88',
          boxShadow: `0 0 8px ${theme === 'cyan' ? '#ff69b4' : '#00ff88'}`,
        }}
      />
    </button>
  );
}