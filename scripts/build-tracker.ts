import { build } from 'esbuild';
import { statSync } from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 14 * 1024;

async function main() {
  const root = path.resolve(import.meta.dirname, '..');
  const outfile = path.join(root, 'public', 't.js');
  await build({
    entryPoints: [path.join(root, 'src/tracker/main.ts')],
    outfile,
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2017',
    legalComments: 'none',
  });
  const size = statSync(outfile).size;
  console.log(`public/t.js ${size} bytes (${(size / 1024).toFixed(2)} KB)`);
  if (size > MAX_BYTES) {
    console.error(`t.js exceeds ${MAX_BYTES} bytes`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
