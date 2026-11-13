import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

// Palette and tokens from reference/theme/tailwind.config.ts (desktop). The
// `/ <alpha-value>` form lets utilities like bg-status-reserved/10 work; the
// desktop writes those as bg-[hsl(var(--status-reserved)/0.1)] instead.
const c = (v: string) => `hsl(var(--${v}) / <alpha-value>)`;

export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
      },
      colors: {
        border: c('border'),
        input: c('input'),
        ring: c('ring'),
        background: c('background'),
        foreground: c('foreground'),
        primary: { DEFAULT: c('primary'), foreground: c('primary-foreground') },
        secondary: { DEFAULT: c('secondary'), foreground: c('secondary-foreground') },
        destructive: { DEFAULT: c('destructive'), foreground: c('destructive-foreground') },
        muted: { DEFAULT: c('muted'), foreground: c('muted-foreground') },
        accent: { DEFAULT: c('accent'), foreground: c('accent-foreground') },
        popover: { DEFAULT: c('popover'), foreground: c('popover-foreground') },
        card: { DEFAULT: c('card'), foreground: c('card-foreground') },
        sidebar: {
          DEFAULT: c('sidebar-background'),
          foreground: c('sidebar-foreground'),
          primary: c('sidebar-primary'),
          'primary-foreground': c('sidebar-primary-foreground'),
          accent: c('sidebar-accent'),
          'accent-foreground': c('sidebar-accent-foreground'),
          border: c('sidebar-border'),
          ring: c('sidebar-ring'),
        },
        status: {
          available: c('status-available'),
          occupied: c('status-occupied'),
          reserved: c('status-reserved'),
          cleaning: c('status-cleaning'),
          maintenance: c('status-maintenance'),
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      minHeight: { touch: '48px' },
      minWidth: { touch: '48px' },
    },
  },
  plugins: [animate],
} satisfies Config;
