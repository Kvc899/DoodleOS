// Writes the built-in app tiles from shell/ui/kit.js as SVG icons: node export-icons.mjs OUTDIR
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2];
globalThis.window = globalThis; globalThis.location = { search: '' }; globalThis.top = globalThis;
globalThis.document = { documentElement: { classList: { add() {} }, dataset: {} }, querySelector: () => null, addEventListener() {} };
const kit = await import(new URL('../shell/ui/kit.js', import.meta.url));
mkdirSync(out, { recursive: true });
for (const [id, svg] of Object.entries(kit.TILES)) {
  const file = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" ').replace(' aria-hidden="true"', '');
  writeFileSync(`${out}/${id}.svg`, file);
  console.log(id);
}
