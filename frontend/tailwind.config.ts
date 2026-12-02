import type { Config } from 'tailwindcss'

// 双主题：实体色用 rgb(var(--x-rgb) / <alpha-value>) 接管，支持 /xx 透明修饰符不回退成 currentColor；
// 半透明边框直接使用 var(--border) / var(--border-subtle) / var(--border-hi)。
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bg-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-rgb) / <alpha-value>)',
        card: 'rgb(var(--card-rgb) / <alpha-value>)',
        'card-hover': 'rgb(var(--card-hover-rgb) / <alpha-value>)',
        border: 'var(--border)',
        'border-subtle': 'var(--border-subtle)',
        'border-hi': 'var(--border-hi)',
        'hover-wash': 'var(--hover-wash)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        'accent-hi': 'rgb(var(--accent-hi-rgb) / <alpha-value>)',
        'accent-ink': 'rgb(var(--accent-ink-rgb) / <alpha-value>)',
        'accent-soft': 'var(--accent-soft)',
        up: 'rgb(var(--up-rgb) / <alpha-value>)',
        down: 'rgb(var(--down-rgb) / <alpha-value>)',
        warn: 'rgb(var(--warn-rgb) / <alpha-value>)',
        info: 'rgb(var(--info-rgb) / <alpha-value>)',
        'up-soft': 'var(--up-soft)',
        'down-soft': 'var(--down-soft)',
        'warn-soft': 'var(--warn-soft)',
        text: 'rgb(var(--text-rgb) / <alpha-value>)',
        'text-2': 'rgb(var(--text-2-rgb) / <alpha-value>)',
        'text-3': 'rgb(var(--text-3-rgb) / <alpha-value>)',
        'text-4': 'rgb(var(--text-4-rgb) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'SF Pro Text', 'Segoe UI', 'Noto Sans SC', 'PingFang SC', 'sans-serif'],
        editorial: ["'Iowan Old Style'", "'Songti SC'", "'Noto Serif SC'", "'Source Han Serif SC'", 'Georgia', 'serif'],
        mono: ['SF Mono', 'JetBrains Mono', 'Fira Code', 'monospace'],
        num: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'SF Pro Display', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config
