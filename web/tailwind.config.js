/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        flap: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        board: { bg: '#0a0c10', tile: '#14171f', edge: '#232838', amber: '#f5c542', green: '#4ade80', red: '#f87171', cyan: '#7ecfff' },
      },
    },
  },
  plugins: [],
};
