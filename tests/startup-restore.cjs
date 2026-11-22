const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('index.js', 'utf8');
const start = source.indexOf('onLayoutReady(){');
const end = source.indexOf('loadKmindApp(e,t,n,i,r,a){', start);
const methods = source.slice(start, end);
const turn = () => new Promise(resolve => setImmediate(resolve));

function setup({ attrs = {}, editors = [], fetchAttrs } = {}) {
  const listeners = new Map(), loads = [], cleanups = [], errors = [], requests = [];
  const api = { async getBlockAttrsForPlugin({ id }) { requests.push(id); return fetchAttrs ? fetchAttrs(id) : attrs; } };
  const Plugin = vm.runInNewContext(`(class {${methods}})`, {
    r: { getAllEditor: () => editors }, ji: { a: 'production' },
    n: () => api, console: { error: (...args) => errors.push(args) }
  });
  const plugin = new Plugin();
  plugin.componentInstances = new Map();
  plugin.eventBus = {
    on(name, handler) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(handler); },
    off(name, handler) { listeners.get(name)?.delete(handler); }
  };
  plugin.loadKmindApp = (...args) => loads.push(args);
  plugin.cleanupKmindInstancesInProtyle = (...args) => cleanups.push(args);
  plugin.cleanupKmindComponent = () => {};
  return { plugin, listeners, loads, requests, cleanups, errors };
}
function documentEditor(id, attrs) {
  const removed = [];
  const child = { classList: { remove: name => removed.push(name) } };
  const root = { getAttribute: key => attrs?.[key] ?? null };
  const element = {
    isConnected: true,
    classList: { remove: name => removed.push(name) },
    querySelector: selector => selector === '.protyle-wysiwyg' ? root : child
  };
  return { protyle: { block: { rootID: id }, element }, removed };
}
(async () => {
  // The initial loaded event has already happened when the plugin subscribes.
  const restored = documentEditor('restored');
  const startup = setup({ attrs: { 'custom-kmind-doctree-doc': 'true' }, editors: [restored] });
  startup.plugin.onLayoutReady(); await turn();
  assert.equal(startup.loads.length, 1);
  assert.equal(startup.loads[0][1], 'restored');
  assert.equal(startup.loads[0][2], 'sy-doctree-doc-dom');
  assert.equal(startup.loads[0][4], 'assets/kmind-doctree-doc-restored.kmind');
  assert.equal(startup.errors.length, 0);
  for (const name of ['loaded-protyle-static', 'loaded-protyle-dynamic', 'switch-protyle']) assert.equal(startup.listeners.get(name).size, 1);
  startup.plugin.onLayoutReady(); await turn();
  for (const handlers of startup.listeners.values()) assert.equal(handlers.size, 1);

  // All saved document modes use the existing asset paths and title.
  for (const [flag, type, path] of [
    ['doc', 'sy-doctree-doc-dom', 'doc'],
    ['moc', 'sy-doctree-moc-dom', 'doc'],
    ['outlinedoc', 'sy-doctree-outlinedoc-dom', 'outlinedoc']
  ]) {
    const editor = documentEditor(flag, { [`custom-kmind-doctree-${flag}`]: 'true', 'custom-kmind-doctree-doc-init-title': 'Saved title' });
    const state = setup();
    await state.plugin.handleProtyleLoaded({ detail: editor });
    assert.equal(state.loads[0][2], type);
    assert.equal(state.loads[0][3], 'Saved title');
    assert.equal(state.loads[0][4], `assets/kmind-doctree-${path}-${flag}.kmind`);
    assert.equal(state.requests.length, 0);
  }
  const normal = setup();
  const regular = documentEditor('normal');
  await normal.plugin.handleProtyleLoaded({ detail: regular });
  assert.equal(normal.loads.length, 0); assert.equal(normal.cleanups.length, 1);
  assert.equal(regular.removed.length, 5);

  // Static/dynamic/switch events can overlap while attributes are loading.
  let resolveAttrs;
  const overlapping = setup({ fetchAttrs: () => new Promise(resolve => { resolveAttrs = resolve; }) });
  const repeated = documentEditor('same');
  const first = overlapping.plugin.handleProtyleLoaded({ detail: repeated });
  const second = overlapping.plugin.handleProtyleLoaded({ detail: repeated });
  await turn(); assert.equal(overlapping.requests.length, 1);
  resolveAttrs({ 'custom-kmind-doctree-doc': 'true' });
  await Promise.all([first, second]); assert.equal(overlapping.loads.length, 1);

  for (const change of ['close', 'navigate', 'unload']) {
    let resolve;
    const state = setup({ fetchAttrs: () => new Promise(done => { resolve = done; }) });
    const editor = documentEditor('old');
    const pending = state.plugin.handleProtyleLoaded({ detail: editor });
    await turn();
    if (change === 'close') editor.protyle.element.isConnected = false;
    if (change === 'navigate') editor.protyle.block.rootID = 'new';
    if (change === 'unload') state.plugin.kmindRestoreDisposed = true;
    resolve({ 'custom-kmind-doctree-doc': 'true' }); await pending;
    assert.equal(state.loads.length, 0, change);
  }
  // A failed attribute read leaves the native document visible and can retry.
  let fail = true;
  const retry = setup({ fetchAttrs: () => { if (fail) throw new Error('temporary failure'); return { 'custom-kmind-doctree-doc': 'true' }; } });
  const retryDoc = documentEditor('retry');
  await assert.rejects(retry.plugin.handleProtyleLoaded({ detail: retryDoc }), /temporary failure/);
  assert.equal(retry.loads.length, 0); assert.equal(retryDoc.removed.length, 0);
  fail = false; await retry.plugin.handleProtyleLoaded({ detail: retryDoc }); assert.equal(retry.loads.length, 1);
  await retry.plugin.handleProtyleLoaded({ detail: {} });

  // Repeated completed events are handled by the actual mount's existing guard.
  const mountStart = source.indexOf('loadKmindApp(e,t,n,i,r,a){', start);
  const mountEnd = source.indexOf('cleanupKmindComponent(e){', mountStart);
  const Mount = vm.runInNewContext(`(class {${source.slice(mountStart, mountEnd)}})`);
  const mount = new Mount(), el = {};
  mount.componentInstances = new Map([['doc', [{ protyle: el, kmindType: 'sy-doctree-doc-dom' }]]]);
  assert.doesNotThrow(() => mount.loadKmindApp(el, 'doc', 'sy-doctree-doc-dom', 'title', 'path', {}));
  console.log('Startup restore: saved tabs, document modes, DOM changes, event races, stale requests and retries passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
