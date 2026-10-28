/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        /* The room */
        bg: {
          0: '#03141d',
          1: '#062636',
          2: '#0a3a4f',
        },
        /* The neon */
        neon: {
          400: '#5ef0ff',
          500: '#22e6ff',
          600: '#0ea5c6',
          700: '#0b7a94',
        },
        /* Anything that needs attention */
        blush: '#ff5fb0',
        amber: {
          400: '#fbbf24',
        },
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
