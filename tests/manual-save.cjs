const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { Blob, File } = require('node:buffer');
const saveHelper = require('../scripts/save-performance.cjs')();
const turn = () => new Promise(resolve => setImmediate(resolve));

function moduleFactory(source, id, context, requireModule) {
  const start = source.indexOf(`"${id}":function`);
  assert.ok(start >= 0, id);
  const functionStart = source.indexOf(':function', start) + 1;
  const next = source.slice(functionStart).search(/},(?:"[0-9a-f]+"|[0-9a-f]+):function/);
  assert.ok(next >= 0, 'module end ' + id);
  const factory = vm.runInNewContext('(' + source.slice(functionStart, functionStart + next + 1) + ')', context);
  const exports = {};
  requireModule.d = (object, key, getter) => Object.defineProperty(object, key, { get: getter });
  requireModule.r = () => {};
  const originalRequire=requireModule;
  const wrapped=id=>id==='kmind-save-performance'?saveHelper:originalRequire(id);
  Object.assign(wrapped,requireModule);
  factory({}, exports, wrapped);
  return exports;
}

(async () => {
  for (const [dataFile, uiFile] of [['index.js', 'index.js'], ['app/app.js', 'app/js/chunk-df089062.js']]) {
    const source = fs.readFileSync(dataFile, 'utf8'), ui = fs.readFileSync(uiFile, 'utf8');
    const notices = [], writes = [], local = new Map();
    const data = { root: { data: { text: 'latest edited text' }, children: [] }, config: {}, theme: {}, layout: 'logicalStructure' };
    const store = { state: {}, getters: { mindMapFullDataWithConfig: data }, commit() {} };
    const widgetNode = { getAttribute: key => ({ 'data-type': 'NodeWidget', 'data-node-id': 'widget', 'custom-data-assets': 'assets/widget.kmind' })[key] || '' };
    const window = { frameElement: { parentElement: { parentElement: widgetNode } } }; window.parent = window;
    const state = { response: { code: 0 }, attrsResponse: { code: 0 }, reject: null, write: null };
    const api = {
      async getBlockAttrs() { return { code: 0, data: {} }; },
      async setBlockAttrs() { return state.attrsResponse; },
      async putFile(options) {
        writes.push(options);
        if (state.reject) throw state.reject;
        return state.write ? state.write(options) : state.response;
      }
    };
    const context = {
      window, document: { getElementById: () => widgetNode }, Blob, File,
      localStorage: { getItem: key => local.get(key) || null, setItem: (key, value) => local.set(key, value) },
      console: { log() {}, error() {} }
    };
    const vue = { ref: value => ({ value }), default: { prototype: { $bus: { $emit() {} } } } };
    const backend = moduleFactory(source, '1e48', context, id => ({
      '88bb': { a: (text, type) => notices.push([type, text]) }, '2b0e': vue,
      '9225': { a: { t: key => key } }, '0e71': api
    })[id] || {});
    const backendFunctions = backend.a();
    const storage = moduleFactory(source, '365c', context, id => ({
      '5848': { a: data }, '2b0e': vue, '1e48': backend, 'c0d6': { a: store, b: store },
      '5c96': { Message: { error: text => notices.push(['error', text]) } },
      '2ef0': { cloneDeep: object => JSON.parse(JSON.stringify(object)) }, 'e907': { a: { get: () => store } }
    })[id] || {});
    const a = ui.indexOf('async manualSave(){'), b = ui.indexOf('isEnableMultiRootType(){', a);
    const method = ui.slice(a, b).replace(/,$/, '');
    const Manual = vm.runInNewContext(`(class {${method}})`, { ...context, an: storage, kmindImageResources: require('../scripts/image-resources.cjs')() });
    function editor(type) {
      const host = new Manual();
      host.$store = store;
      host.injectConfig = { type, name: 'test', syDocId: 'doc', doctreeDocPath: type === 'sy-doctree-outlinedoc-dom' ? 'assets/outline.kmind' : 'assets/doc.kmind' };
      host.mindMap = { getData: () => data };
      host.$t = key => key;
      host.$message = Object.fromEntries(['success', 'error', 'warning', 'info'].map(type => [type, text => notices.push([type, text])]));
      return host;
    }
    const types = ['sy-plugin', 'sy-doctree-doc-dom', 'sy-doctree-outlinedoc-dom', 'sy-widget'];
    for (const type of types) {
      notices.length = 0; writes.length = 0;
      const host = editor(type); assert.equal(await host.manualSave(), true);
      assert.deepEqual(notices, [['success', 'edit.manualSaveSuccess']]);
      assert.equal(writes.length, 1); assert.equal(host.kmindManualSaving, false);
      assert.equal(JSON.parse(await writes[0].file.text()).root.data.text, 'latest edited text');
      for (const failure of ['code', 'network', 'unconfirmed']) {
        notices.length = 0;
        state.response = failure === 'code' ? { code: -1, msg: 'disk full' } : failure === 'unconfirmed' ? null : { code: 0 };
        state.reject = failure === 'network' ? new Error('offline') : null;
        assert.equal(await host.manualSave(), false);
        assert.deepEqual(notices, [['error', 'edit.manualSaveFailed']]);
        assert.equal(host.kmindManualSaving, false);
      }
      state.response = { code: 0 }; state.reject = null;
    }
    for (const type of ['sy-widget', 'sy-doctree-doc-dom']) {
      notices.length = 0; writes.length = 0; state.attrsResponse = { code: -1, msg: 'attribute failure' };
      assert.equal(await editor(type).manualSave(), false);
      assert.deepEqual(notices, [['error', 'edit.manualSaveFailed']]); assert.equal(writes.length, 0);
    }
    state.attrsResponse = { code: 0 };
    // No success toast before the write completes, or for duplicate in-flight requests.
    notices.length = 0; writes.length = 0;
    let complete;
    state.write = () => new Promise(resolve => { complete = resolve; });
    const host = editor('sy-doctree-doc-dom'), pending = host.manualSave();
    await turn(); assert.equal(writes.length, 1); assert.equal(notices.length, 0);
    assert.equal(await host.manualSave(), false); assert.equal(writes.length, 1);
    complete({ code: 0 }); assert.equal(await pending, true);
    assert.deepEqual(notices, [['success', 'edit.manualSaveSuccess']]); state.write = null;
    for (const type of ['sy-widget-mirror', 'sy-doctree-moc-dom']) {
      notices.length = 0; writes.length = 0;
      assert.equal(await editor(type).manualSave(), false); assert.equal(writes.length, 0);
      assert.deepEqual(notices, [['info', 'edit.manualSaveUnavailable']]);
    }
    // Successful automatic saves stay silent; their existing error messages remain.
    notices.length = 0;
    assert.equal(await backendFunctions.saveDataToPlugin(data, { name: 'test' }), true);
    assert.equal(notices.length, 0);
    state.reject = new Error('automatic save failure');
    await assert.doesNotReject(backendFunctions.saveDataToPlugin(data, { name: 'test' }));
    assert.equal(notices.filter(([kind]) => kind === 'error').length, 1); state.reject = null;
    notices.length = 0;
    assert.equal(await editor(undefined).manualSave(), true);
    assert.equal(notices[0][0], 'success'); assert.ok(local.get('SIMPLE_MIND_MAP_DATA'));
    for (const text of ['导图已保存', 'Mind map saved', '導圖已儲存']) assert.ok(source.includes(text));
    console.log(dataFile + ': confirmed save notifications, failed writes, pending requests, document/widget modes and silent autosaves passed');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
