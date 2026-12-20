/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/pages/admin/Billing*.jsx',
    './src/components/billing/*.jsx',
    './src/components/common/*.jsx',
    './src/App.jsx',
  ],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['Outfit', '"Plus Jakarta Sans"', 'sans-serif'],
      },
      colors: {
        clinic: {
          50: '#fdf4f8',
          100: '#f7dae7',
          200: '#ecc7d3',
          300: '#e2b4c1',
          400: '#d898a7',
          500: '#d38c9d',
          600: '#ba647b',
          700: '#a55166',
          800: '#70263c',
          900: '#4a1926',
        },
      },
    },
  },
  plugins: [],
};
