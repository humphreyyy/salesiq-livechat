import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function prepareRelease(source, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Use a version such as 0.1.1');
  const current = source.match(/^\/\/ @version\s+(\S+)$/m)?.[1];
  if (!current) throw new Error('Userscript is missing @version');
  const old = current.split('.').map(Number);
  const next = version.split('.').map(Number);
  const changedIndex = next.findIndex((part, index) => part !== old[index]);
  if (changedIndex < 0 || next[changedIndex] < old[changedIndex]) throw new Error('New version must be greater than current version');
  const script = source.replace(/^(\/\/ @version\s+)\S+$/m, `$1${version}`);
  const header = script.match(/^\/\/ ==UserScript==[\s\S]*?^\/\/ ==\/UserScript==/m)?.[0];
  if (!header) throw new Error('Missing userscript header');
  return { script, meta: `${header}\n` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = new URL('../salesiq-livechat.user.js', import.meta.url);
  const { script, meta } = prepareRelease(readFileSync(path, 'utf8'), process.argv[2] || '');
  const packagePath = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  pkg.version = process.argv[2];
  writeFileSync(path, script);
  writeFileSync(new URL('../salesiq-livechat.meta.js', import.meta.url), meta);
  writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Prepared ${pkg.version}; run npm run check && npm test, then commit and push all three files.`);
}
