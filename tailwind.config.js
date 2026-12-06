/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--voco-font-sans)', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--voco-font-display)', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        hindi: ['var(--voco-font-hindi)', "'Noto Sans Devanagari'", 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        voco: {
          page: 'var(--voco-bg-page)',
          card: 'var(--voco-bg-card)',
          surface: 'var(--voco-bg-surface)',
          hover: 'var(--voco-bg-surface-hover)',
          border: 'var(--voco-border)',
          'border-subtle': 'var(--voco-border-subtle)',
          'border-strong': 'var(--voco-border-strong)',
          primary: 'var(--voco-text-primary)',
          secondary: 'var(--voco-text-secondary)',
          muted: 'var(--voco-text-muted)',
          accent: 'var(--voco-accent)',
          'accent-hover': 'var(--voco-accent-hover)',
          'accent-soft': 'var(--voco-accent-soft)',
          'accent-border': 'var(--voco-accent-border)',
          'on-accent': 'var(--voco-on-accent)',
          success: 'var(--voco-success)',
          'success-soft': 'var(--voco-success-soft)',
          danger: 'var(--voco-danger)',
          'danger-soft': 'var(--voco-danger-soft)',
          warning: 'var(--voco-warning)',
          'warning-soft': 'var(--voco-warning-soft)',
          info: 'var(--voco-info)',
          'info-soft': 'var(--voco-info-soft)',
          scrim: 'var(--voco-scrim)',
        },
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          500: '#6554F5',
          600: '#5243E4',
          700: '#4334D0',
          800: '#372AB0',
          900: '#2E2290',
        },
        // Soft Charcoal Dark Mode palette with clearly visible charcoal borders:
        // 950 = Card background (#1B1D25)
        // 900 = Secondary surface / inner containers (#222530)
        // 850 = Dividers (#2E3341)
        // 800 = Visible borders (#3E4452)
        // 700 = Hover border (#4F5568)
        // 500 = Muted text (#A5A8B5)
        // 400 = Secondary text (#8B8E9C)
        // 100 = Primary dark text (#F1F1F5)
        zinc: {
          50: '#FAFAFD',
          100: '#F1F1F5',
          200: '#E2E4EC',
          300: '#C8CADB',
          400: '#8B8E9C',
          500: '#A5A8B5',
          600: '#6B6E80',
          700: '#4F5568',
          800: '#3E4452',
          850: '#2E3341',
          900: '#222530',
          950: '#1B1D25',
        },
        dark: {
          bg: '#121318',
          card: '#1B1D25',
          surface: '#222530',
          border: '#3E4452',
          divider: '#2E3341',
          text: '#F1F1F5',
          muted: '#A5A8B5',
          accent: '#8875F5',
          success: '#28C995',
        },
      },
      boxShadow: {
        'card': 'var(--voco-shadow-card)',
        'card-hover': '0 4px 12px 0 rgba(0, 0, 0, 0.06), 0 2px 4px -1px rgba(0, 0, 0, 0.04)',
        'elevated': 'var(--voco-shadow-elevated)',
      },
      borderRadius: {
        'card': 'var(--voco-radius-card)',
        'control': 'var(--voco-radius-control)',
        'pill': 'var(--voco-radius-pill)',
        'sheet': 'var(--voco-radius-sheet)',
        '2xl': '1rem',
        '3xl': '1.25rem',
      },
      borderWidth: {
        'DEFAULT': 'var(--voco-border-width, 1px)',
        'theme': 'var(--voco-border-width, 1px)',
      },
      spacing: {
        'voco-card': 'var(--voco-space-card)',
        'voco-gap': 'var(--voco-space-gap)',
      },
    },
  },
  plugins: [],
}
