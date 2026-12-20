// Tiny build: copies the ESM source and writes a CommonJS twin. No dependencies.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/index.mjs'), 'utf8');
const types = readFileSync(join(root, 'src/index.d.ts'), 'utf8');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

if (!source.includes(`const VERSION = '${pkg.version}';`)) {
  throw new Error(`VERSION in src/index.mjs does not match package.json ${pkg.version}`);
}
const exportBlock = "export { ReceiptEdit, ReceiptEditError, VERSION, DEFAULT_BASE_URL };\nexport default ReceiptEdit;\n";
if (!source.endsWith(exportBlock)) throw new Error('src/index.mjs must end with the export block');

const cjs = "'use strict';\n" + source.slice(0, -exportBlock.length) +
  'module.exports = { ReceiptEdit, ReceiptEditError, VERSION, DEFAULT_BASE_URL, default: ReceiptEdit };\n';

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/index.mjs'), source);
writeFileSync(join(root, 'dist/index.cjs'), cjs);
writeFileSync(join(root, 'dist/index.d.ts'), types);
writeFileSync(join(root, 'dist/index.d.cts'), types);
console.log('built dist/index.mjs, dist/index.cjs, dist/index.d.ts, dist/index.d.cts');
