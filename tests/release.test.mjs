import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareRelease } from '../scripts/release.mjs';
const source = readFileSync(new URL('../salesiq-livechat.user.js', import.meta.url), 'utf8');
const baseline = source.replace(/^(\/\/ @version\s+)\S+$/m, '$10.1.0');
test('a new version updates both the script and its update manifest', () => {
  const { script, meta } = prepareRelease(baseline, '0.2.0');
  assert.match(script, /@version\s+0\.2\.0/);
  assert.equal(script.slice(0, meta.length), meta);
  assert(!meta.includes('(() =>'));
  assert.equal(script.slice(meta.length), baseline.slice(baseline.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length + 1));
});
test('rejects equal, older and malformed versions', () => {
  for (const version of ['0.1.0', '0.0.9', '0.1', 'oops', '']) assert.throws(() => prepareRelease(baseline, version));
});
test('handles patch, minor and major upgrades', () => {
  for (const version of ['0.1.1', '0.2.0', '1.0.0']) assert.match(prepareRelease(baseline, version).meta, new RegExp(`@version\\s+${version.replaceAll('.', '\\.')}`));
});
