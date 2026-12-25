import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../plan-toggle/' + path, import.meta.url), 'utf8');
const source = read('client.js');
const success = { ok: true, value: { result: { kind: 'success' } } };
const tick = () => new Promise(resolve => setImmediate(resolve));

// Expose private functions only inside the test VM; no runtime test exports.
function setup(document) {
  let api, module, timer;
  const window = { __ModuleLoader__: { load(m) { module = m; } } };
  const sandbox = { window, document, AbortController, setTimeout(fn) { timer = fn; }, clearTimeout() {} };
  runInNewContext(source, sandbox);
  assert.equal(module.id, JSON.parse(read('package.json')).name);
  runInNewContext(source.replace('    return {\n      inject:',
    '    window.api = { controller, effective, focusedCard }; return {\n      inject:'), sandbox);
  const plugin = module.factory(() => ({}));
  api = window.api;
  const calls = [], errors = [], refresh = [];
  const byId = { A: { retainedBy: { mainView: 1 } }, B: { retainedBy: { mainView: 0 } } };
  const ctx = {
    sessions: { list: { getSnapshot: () => ({ byId }) }, async refreshProjections(id) { refresh.push(id); } },
    remote: { commands: { execute(id, line, files, signal) {
      assert.equal(last.prevented, true);
      return new Promise((resolve, reject) => calls.push({ id, line, files, signal, resolve, reject }));
    } } }
  };
  const view = { conversationVariant: 'main', conversationSession: 'A' };
  const card = { closest: () => ({ dataset: view }) };
  const keys = api.controller(ctx, e => e.outside ? undefined : card);
  function bind(mode, allowed = true) {
    const id = view.conversationSession;
    keys.bind(card, { id, mode, allowed, error: value => { if (value) errors.push(id); } });
  }
  bind(false);
  let last;
  function press(extra = {}) {
    last = { key: 'Tab', shiftKey: true, cancelable: true, prevented: false,
      preventDefault() { this.prevented = true; }, ...extra };
    keys.keydown(last);
    return last.prevented;
  }
  return { ...api, plugin, window, ctx, byId, keys, press, bind, calls, errors, refresh, view, timeout: () => timer() };
}

test('native effective target includes queued entry and cancellation', () => {
  const { effective } = setup();
  for (const plan of [undefined, null, {}, { active: true }]) assert.equal(effective(plan), undefined);
  for (const active of [true, false]) for (const pending of [true, false])
    assert.equal(effective({ active, pending }), active !== pending);
});

test('only the exact cancellable gesture in the active main seat is claimed', () => {
  const { press, calls, bind, view, byId } = setup();
  for (const extra of [{ key: 'T' }, { shiftKey: false }, { ctrlKey: true }, { altKey: true },
    { metaKey: true }, { isComposing: true }, { keyCode: 229 }, { cancelable: false },
    { defaultPrevented: true }, { outside: true }]) assert.equal(press(extra), false);
  bind(undefined); assert.equal(press(), false);
  bind(false, false); assert.equal(press(), false);
  bind(false); view.conversationVariant = 'embedded'; assert.equal(press(), false);
  view.conversationVariant = 'main'; view.conversationSession = 'B'; assert.equal(press(), false);
  bind(true); assert.equal(press(), false);
  delete byId.B; assert.equal(press(), false);
  assert.equal(calls.length, 0);
});

test('repeat, RPC-first, projection-first and manual changes', async () => {
  const { press, calls, bind } = setup();
  assert.ok(press({ repeat: true })); assert.equal(calls.length, 0);
  assert.ok(press()); assert.ok(press()); assert.equal(calls.length, 1);
  assert.equal(calls[0].files.length, 0);
  calls[0].resolve(success); await tick(); press(); assert.equal(calls.length, 1);
  bind(true); press(); bind(false); press(); assert.equal(calls.length, 2);
  calls[1].resolve(success); await tick(); bind(true); press();
  assert.deepEqual(calls.map(c => c.line), ['/plan', '/plan off', '/plan off']);
});

test('late A failure cannot affect B or release its lock', async () => {
  const { press, calls, bind, byId, view, errors, refresh } = setup();
  press(); byId.A.retainedBy.mainView = 0; byId.B.retainedBy.mainView = 1;
  view.conversationSession = 'B'; bind(true); press();
  calls[0].reject(Error('offline')); await tick(); press();
  assert.deepEqual(calls.map(c => c.id), ['A', 'B']);
  assert.deepEqual(errors, []); assert.deepEqual(refresh, ['A']);
});

test('rejection, missing command, business failure and timeout release once', async () => {
  const { press, calls, errors, timeout, refresh } = setup();
  for (const response of [{ ok: false }, { ok: true }, { ok: true, value: { result: { kind: 'error' } } }]) {
    press(); calls.at(-1).resolve(response); await tick();
  }
  press(); calls[3].reject(Error('offline')); await tick();
  press(); timeout(); assert.ok(calls[4].signal.aborted); press();
  calls[4].resolve(success); await tick(); press();
  assert.equal(calls.length, 6); assert.equal(errors.length, 5); assert.deepEqual(refresh, errors);
});

function catalog(ctx, window) {
  const rows = new Map(), disposers = [], listeners = new Set();
  let locale = 'zh', dictionaries;
  ctx.locale = {
    register(ns, values) { dictionaries = values; return () => { dictionaries = undefined; }; },
    bind: () => key => dictionaries[locale][key]
  };
  ctx.shortcuts = { registerFixed(row) {
    assert.ok(!rows.has(row.id));
    rows.set(row.id, row);
    return () => rows.delete(row.id);
  } };
  ctx.effect = fn => disposers.push(fn());
  ctx.slots = { inject() {}, register() {} };
  window.addEventListener = (type, fn, opts) => {
    assert.equal(type, 'keydown'); assert.ok(opts.capture); assert.equal(opts.passive, false); listeners.add(fn);
  };
  window.removeEventListener = (_, fn, capture) => { assert.ok(capture); listeners.delete(fn); };
  return { rows, listeners, language: id => { locale = id; },
    unload: () => disposers.splice(0).reverse().forEach(fn => fn()) };
}

function noticePage() {
  const messages = [];
  return { messages, getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    body: { appendChild(node) { messages.push(node.textContent); } } };
}

test('both standalone bundles accept all versions and share the notice per release', () => {
  const document = noticePage();
  const storage = new Map();
  const window = { localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) } };
  for (const prefix of ['', '../']) {
    const pkg = JSON.parse(read(prefix + 'package.json'));
    assert.equal(pkg.engines?.dsh, undefined);
    assert.ok(!Object.keys(pkg.peerDependencies || {}).some(k => /^@deepseek-ai\/dsh(-|$)/.test(k)));
    const js = read(prefix + 'client.js');
    const fn = js.match(/function versionNotice\(ctx, label\) \{[\s\S]*?\n    \}/)[0];
    const notify = runInNewContext(`(${fn})`, { window, document, setTimeout() {} });
    for (const version of [undefined, '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '1.0.0']) {
      notify({ modules: { manifest: { release: { version } } } }, 'Reference:');
    }
    assert.equal(document.messages.length, 3);
    assert.match(document.messages[0], /0\.3\.0-rc\.5.*0\.3\.0-rc\.4/);
  }
});

test('plan toggle loads on rc.5 without storage and yields the key without commands', () => {
  const document = noticePage();
  const { plugin, ctx, window } = setup(document);
  const host = catalog(ctx, window);
  ctx.modules = { manifest: { release: { version: '0.3.0-rc.5' } } };
  plugin.apply(ctx);
  assert.equal(host.listeners.size, 1);
  assert.match(document.messages[0], /rc\.5.*rc\.4/);
  host.unload();
  delete ctx.remote.commands.execute;
  plugin.apply(ctx);
  assert.equal(host.listeners.size, 0);
  assert.equal(host.rows.size, 0);
  assert.match(document.messages.at(-1), /remote.commands.execute/);
  host.unload();
});

test('fixed reference follows locale and accepts bilingual and keycap searches', () => {
  const { plugin, ctx, window } = setup();
  const host = catalog(ctx, window);
  plugin.apply(ctx);
  const row = host.rows.get('plan-toggle.toggle');
  assert.equal(row.group, 'input');
  assert.deepEqual([...row.keys], ['Shift', 'Tab']);
  assert.deepEqual(JSON.parse(JSON.stringify(row.bindings)), [{ code: 'Tab', modifiers: ['shift'] }]);
  const deck = read('../client.js');
  const matches = runInNewContext(deck.slice(deck.indexOf('function subsequence('), deck.indexOf('function matchScore(')) +
    deck.slice(deck.indexOf('function matchesReference('), deck.indexOf('function SystemTab(')) + '\nmatchesReference');
  for (const locale of ['zh', 'en']) {
    host.language(locale);
    const entry = { ...row, label: row.label() };
    assert.match(entry.label, locale === 'zh' ? /切换计划模式/ : /Toggle plan mode/);
    for (const query of ['', '计划模式', 'PLAN MODE', 'Shift+Tab', 'shift + tab', 'Shift Tab', 'shifttab'])
      assert.ok(matches(entry, query), query);
    assert.ok(!matches(entry, '权限'));
    assert.ok(!matches({ id: 'other', label: 'Stop', keys: ['Esc'] }, '计划模式'));
  }
  host.unload();
});

test('cleanup aborts pending work and detaches the same capture callback', async () => {
  const { keys, press, calls, errors, plugin, ctx, window } = setup();
  press(); keys.dispose(); calls[0].reject(Error('disposed')); await tick();
  assert.ok(calls[0].signal.aborted); assert.deepEqual(errors, []);
  const { rows, listeners, unload } = catalog(ctx, window);
  for (let i = 0; i < 2; i++) {
    plugin.apply(ctx); assert.equal(listeners.size, 1); assert.equal(rows.size, 1);
    unload(); assert.equal(listeners.size, 0); assert.equal(rows.size, 0);
  }
});
