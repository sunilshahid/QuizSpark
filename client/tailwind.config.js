/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      keyframes: {
        'pop-in': {
          '0%': { opacity: '0', transform: 'translateY(-12px) scale(0.95)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'streak-glow': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(99, 102, 241, 0.35)' },
          '50%': { boxShadow: '0 0 24px 4px rgba(168, 85, 247, 0.45)' },
        },
      },
      animation: {
        'pop-in': 'pop-in 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'streak-glow': 'streak-glow 2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
