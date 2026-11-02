import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('../salesiq-livechat.user.js', import.meta.url), 'utf8');
const meta = readFileSync(new URL('../salesiq-livechat.meta.js', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
new Script(source);
const header = source.match(/^\/\/ ==UserScript==[\s\S]*?^\/\/ ==\/UserScript==/m)?.[0];
assert.equal(meta, `${header}\n`, 'Update metadata must match the installed script header');
assert.equal(source.match(/^\/\/ @version\s+(\S+)$/m)?.[1], pkg.version, 'Versions must agree');
assert.deepEqual([...source.matchAll(/^\/\/ @match\s+(\S+)$/gm)].map(match => match[1]), ['https://salesiq.zoho.eu/faceit/*']);
for (const [key, suffix] of [['updateURL', 'meta'], ['downloadURL', 'user']]) {
  assert.equal(source.match(new RegExp(`^// @${key}\\s+(\\S+)$`, 'm'))?.[1],
    `https://github.com/humphreyyy/salesiq-livechat/raw/refs/heads/main/salesiq-livechat.${suffix}.js`);
}
assert(!/\b(?:fetch|XMLHttpRequest|eval)\s*\(/.test(source), 'Runtime must not fetch or evaluate remote code');
console.log(`Syntax, domain scope, update URLs and metadata verified for ${pkg.version}.`);
