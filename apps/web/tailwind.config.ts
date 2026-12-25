/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: '#FAF8F5',
        linen: '#F3EFE9',
        forest: {
          DEFAULT: '#133C35',
          dark: '#0D2A25',
          light: '#1F564C',
        },
        brass: {
          DEFAULT: '#B88A44',
          light: '#D4AC6E',
          dark: '#946D31',
        },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
