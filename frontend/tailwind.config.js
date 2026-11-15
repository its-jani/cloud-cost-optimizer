/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Slate/zinc-based SaaS palette. No neon gradients — high-contrast, dense tables.
        ink: {
          950: '#0a0a0b',
          900: '#111113',
          850: '#161618',
          800: '#1c1c1f',
          700: '#27272a',
          600: '#3f3f46',
          500: '#71717a',
          400: '#a1a1aa',
          300: '#d4d4d8',
          200: '#e4e4e7',
          100: '#f4f4f5',
        },
        // Semantic accents — muted, high-utility. Not decorative.
        accent: {
          DEFAULT: '#0ea5e9', // sky-500 for links / primary actions
          focus:   '#38bdf8',
          danger:  '#ef4444',
          warn:    '#f59e0b',
          ok:      '#10b981',
        },
      },
      fontFamily: {
        // Tabular figures make cost columns line up.
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
};
