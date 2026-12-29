import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Folds the built script and stylesheet into index.html so the app opens straight from disk. */
function singleFile(): Plugin {
  return {
    name: 'single-file',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') return;
      let page = String(html.source);
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === 'chunk') {
          const code = item.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '\\x3C!--');
          page = page.replace(new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`), '');
          page = page.replace('</body>', () => `<script type="module">${code}</script></body>`);
          delete bundle[name];
        } else if (name.endsWith('.css')) {
          page = page.replace(new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`), () => `<style>${item.source}</style>`);
          delete bundle[name];
        }
      }
      html.source = page;
    },
  };
}

/** Puts fonts into the single file compressed, which halves them. `fonts.ts` unpacks them. */
function packedFonts(): Plugin {
  return {
    name: 'packed-fonts',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('.ttf?url')) return;
      const data = gzipSync(readFileSync(id.slice(0, -4)), { level: 9 }).toString('base64');
      return `export default "data:application/gzip;base64,${data}"`;
    },
  };
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: [react(), ...(single ? [packedFonts(), singleFile()] : [])],
    optimizeDeps: { exclude: ['harfbuzzjs'] },
    build: {
      target: 'esnext',
      outDir: single ? 'dist-single' : 'dist',
      assetsInlineLimit: single ? () => true : 0,
      modulePreload: single ? false : undefined,
      chunkSizeWarningLimit: 4000,
      ...(single ? { rollupOptions: { output: { codeSplitting: false } } } : {}),
    },
    test: { include: ['tests/**/*.test.ts'] },
  };
});
