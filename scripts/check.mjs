#!/usr/bin/env node
// Zero-dependency repository checks. Run with: npm run check
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { apply } from '../index.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (file) => readFileSync(join(root, file), 'utf8');
let passed = 0;
const ok = (name) => { passed += 1; console.log(`✓ ${name}`); };

// 1. JavaScript syntax.
execFileSync(process.execPath, ['--check', join(root, 'client.js')], { stdio: 'pipe' });
ok('client.js syntax');

// 2. JSON manifests and locale metadata.
for (const file of ['package.json', 'locale/zh.json', 'locale/en.json']) JSON.parse(read(file));
ok('JSON files parse');

// 3. Runtime locale dictionaries stay aligned.
const source = read('client.js');
const dictionaryKeys = (name) => {
  const start = source.indexOf(`const ${name} = {`);
  assert.ok(start >= 0, `missing "${name}" dictionary`);
  const end = source.indexOf('};', start);
  return new Set([...source.slice(start, end).matchAll(/'([a-zA-Z0-9_.-]+)':/g)].map((match) => match[1]));
};
const zh = dictionaryKeys('zh');
const en = dictionaryKeys('en');
const missingZh = [...en].filter((key) => !zh.has(key));
const missingEn = [...zh].filter((key) => !en.has(key));
assert.deepEqual(missingZh, [], `keys missing from zh: ${missingZh.join(', ')}`);
assert.deepEqual(missingEn, [], `keys missing from en: ${missingEn.join(', ')}`);
ok(`zh/en locale keys aligned (${zh.size} keys)`);

// 4. package.json files whitelist still covers the runtime files.
const pkg = JSON.parse(read('package.json'));
for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg']) {
  assert.ok(pkg.files.includes(file), `package.json "files" is missing ${file}`);
}
ok('manifest "files" covers runtime files');

// 5. Module factory evaluates with a mocked host (catches top-level errors).
let factory;
const React = {
  createElement: () => null,
  Fragment: {},
  useState: () => [null, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null }),
  useReducer: () => [null, () => {}],
  useCallback: (fn) => fn,
  useSyncExternalStore: () => undefined,
};
const context = {
  window: { __ModuleLoader__: { load: (definition) => { factory = definition.factory; } } },
  console,
  localStorage: { getItem: () => null, setItem: () => {} },
  document: {},
  navigator: {},
  setTimeout,
  clearTimeout,
};
vm.runInNewContext(source, context, { filename: 'client.js' });
assert.equal(typeof factory, 'function', 'module factory was not registered');
const plugin = factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected require("${name}")`);
});
assert.equal(typeof plugin.apply, 'function', 'plugin.apply is missing');
assert.ok(Array.isArray(plugin.inject) && plugin.inject.length > 0, 'plugin.inject is missing');
ok(`module factory evaluates (${plugin.inject.length} injects)`);

// 6. Exercise the registered route without fetching from a real remote.
let handler;
const commands = [];
apply({
  effect: (setup) => setup(),
  webServer: { register: (route) => { handler = route.handler; } },
  subprocess: {
    resolveExecutable: async () => 'git',
    spawn({ argv }) {
      const op = argv[3];
      commands.push(op);
      const text = op === 'status' ? '# branch.head main\n# branch.ab +2 -0\n' : '';
      return { done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text }) } } };
    },
  },
});
async function request(path, op = 'status') {
  const req = Readable.from([Buffer.from(JSON.stringify({ path, op }))]);
  req.method = op === 'status' ? 'GET' : 'POST';
  req.headers = { 'content-type': 'application/json' };
  req.url = `/shortcut-ext/git?op=${op}&path=${encodeURIComponent(path)}&fetch=1`;
  const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await handler(req, res, { principal: { kind: 'owner' } });
  return res;
}
const plain = join(root, 'scripts');
const result = await request(plain);
assert.equal(result.statusCode, 200);
assert.deepEqual(result.body, { isRepository: false });
for (const path of ['relative', join(root, 'package.json'), join(root, 'missing-directory')]) {
  assert.equal((await request(path)).statusCode, 400);
}
for (const op of ['pull', 'push', 'sync']) assert.equal((await request(plain, op)).statusCode, 400);
assert.deepEqual(commands, []);
ok('ordinary directories skip git; invalid paths and non-repository writes are rejected');

// Source archives may not include the checkout's .git marker.
if (existsSync(join(root, '.git'))) {
  const status = await request(root);
  assert.equal(status.body.branch, 'main');
  assert.equal(status.body.ahead, 2);
  assert.deepEqual(commands, ['fetch', 'status', 'log']);
  assert.equal((await request(root, 'push')).body.ok, true);
  assert.equal(commands.at(-1), 'push');
  ok('repository status and push still reach the git provider');
}

// 7. Simulate window events and a workspace revisit after git init.
const timers = new Set();
const page = new EventTarget();
const browser = new EventTarget();
let probes = 0;
let snapshot = result.body;
const watch = vm.runInNewContext(source.slice(source.indexOf('const GIT_ROUTE ='), source.indexOf('function useRepoStatus(')) + '\nwatchRepoStatus', {
  document: page, window: browser,
  setInterval(fn) { timers.add(fn); return fn; },
  clearInterval(fn) { timers.delete(fn); },
  fetch: async () => { probes++; return { ok: true, json: async () => snapshot }; },
});
const settle = () => new Promise((resolve) => setImmediate(resolve));
const stop = watch(plain);
await settle();
assert.equal(timers.size, 0);
browser.dispatchEvent(new Event('focus'));
page.dispatchEvent(new Event('visibilitychange'));
assert.equal(probes, 1);
stop();
snapshot = { branch: 'main' };
const stopRepo = watch(plain);
await settle();
assert.equal(probes, 2);
assert.equal(timers.size, 1);
browser.dispatchEvent(new Event('focus'));
await settle();
for (const tick of timers) await tick();
assert.equal(probes, 4);
stopRepo();
assert.equal(timers.size, 0);
ok('non-repository polling stops; revisiting a newly initialized repository resumes refresh');

console.log(`\n${passed} checks passed`);
