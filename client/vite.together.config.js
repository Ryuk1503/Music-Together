import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import defaults from './vite.config.js';
import tailwind from './tailwind.config.js';

const primary = Object.fromEntries(Object.entries(tailwind.theme.extend.colors.primary).map(([shade, hex]) => [
  shade,
  `rgb(var(--primary-${shade}, ${hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(' ')}) / <alpha-value>)`,
]));

export default mergeConfig(defaults, defineConfig({
  base: './',
  publicDir: false,
  build: { rollupOptions: { input: fileURLToPath(new URL('./together-account.html', import.meta.url)) } },
  css: {
    postcss: {
      plugins: [tailwindcss({
        ...tailwind,
        theme: { extend: { colors: { ...tailwind.theme.extend.colors, primary } } },
      }), autoprefixer()],
    },
  },
}));
