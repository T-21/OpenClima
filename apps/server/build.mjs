import { build } from 'esbuild';

// Bundle the server together with the workspace packages into one file.
// Third-party runtime dependencies stay external and are installed in the image.
await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external: ['fastify', '@fastify/*', 'mqtt', 'ws', 'zod'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log('server built: dist/main.js');
