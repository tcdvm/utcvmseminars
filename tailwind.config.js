import daisyui from 'daisyui'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {}
  },
  plugins: [daisyui],
  daisyui: {
    // Light by default, dark when the system is set to dark mode.
    themes: ['light', 'dark'],
    darkTheme: 'dark'
  }
}
