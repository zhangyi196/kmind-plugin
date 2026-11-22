const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

// Evaluate the actual bundled methods; no external dependencies or SiYuan data.
for (const [file, name] of [['index.js', 'q'], ['app/js/chunk-034978b9.js', 'H']]) {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.indexOf(`class ${name}{`);
  const end = source.indexOf(`}${name}.ACTIVE_INSTANCE_ID=null;`, start) + 1;
  const body = {}, document = { body }, listeners = new Set();
  const window = {
    addEventListener(type, fn, capture) { assert.equal(capture, true); listeners.add(fn); },
    removeEventListener(type, fn) { listeners.delete(fn); },
    getComputedStyle() { return {}; }
  };
  const Command = vm.runInNewContext(source.slice(start, end) + `;${name}`, { window, document });
  // Key parsing is unchanged. These cases exercise ownership and event routing.
  Command.prototype.checkKey = (event, key) => event.key === key;
  function create(uid) {
    const events = {}, attrs = new Map();
    const el = {
      contains(t) { return t === el || t?.owner === el; },
      hasAttribute(k) { return attrs.has(k); },
      setAttribute(k, v) { attrs.set(k, v); }, removeAttribute(k) { attrs.delete(k); },
      focus() { document.activeElement = el; },
      addEventListener() {}, removeEventListener() {},
      getClientRects() { return [{}]; }, getBoundingClientRect() { return { width: 100, height: 100 }; }
    };
    const mindMap = { uid, el, opt: {}, renderer: { activeNodeList: [{}] }, on(k, fn) { events[k] = fn; } };
    return { command: new Command({ mindMap }), el, mindMap, events };
  }
  function event(target, key, extra = {}) {
    return { target, key, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
  }
  function dispatch(e) { for (const fn of listeners) { fn(e); if (e.stopped) break; } }
  const a = create('a'), b = create('b'); let calls = 0;
  for (const map of [a, b]) for (const key of ['Tab', 'Delete', 'Enter', 'F2', 'Control+z', 'Control+v']) map.command.addShortcut(key, () => calls++);
  a.command.onCanvasPointerDown(event(a.el));
  assert.equal(document.activeElement, a.el);
  a.events.svg_mouseleave();
  for (const key of ['Tab', 'Delete', 'Enter', 'F2', 'Control+z']) {
    const before = calls, e = event(a.el, key); dispatch(e);
    assert.equal(calls, before + 1); assert.equal(e.prevented, true);
  }
  // SiYuan's outer editable document must not block the nested mind map.
  const node = { owner: a.el, closest() { return { hostEditor: true }; } };
  let before = calls; dispatch(event(node, 'Tab')); assert.equal(calls, before + 1);
  const control = { owner: a.el }, input = { owner: a.el, closest() { return control; } };
  for (const e of [event(input, 'Delete'), event(a.el, 'Tab', { isComposing: true }), event(a.el, 'Tab', { keyCode: 229 }), event({}, 'Delete')]) {
    before = calls; dispatch(e); assert.equal(calls, before); assert.equal(e.prevented, undefined);
  }
  for (const flag of ['readonly', 'paused', 'custom', 'before']) {
    a.mindMap.opt.readonly = flag === 'readonly'; a.command.isPause = flag === 'paused';
    a.mindMap.opt.customCheckEnableShortcut = flag === 'custom' ? function () { assert.equal(this, a.command); return false; } : null;
    a.mindMap.opt.beforeShortcutRun = flag === 'before' ? () => true : null;
    before = calls; dispatch(event(a.el, 'Tab')); assert.equal(calls, before);
  }
  a.mindMap.opt.beforeShortcutRun = null;
  const paste = event(a.el, 'Control+v'); dispatch(paste); assert.equal(paste.prevented, undefined);
  b.command.onCanvasPointerDown(event(b.el));
  before = calls; dispatch(event(a.el, 'Delete')); assert.equal(calls, before);
  dispatch(event(b.el, 'Tab')); assert.equal(calls, before + 1);
  b.command.onCanvasBlur({ relatedTarget: {} });
  before = calls; dispatch(event(body, 'Delete')); assert.equal(calls, before);
  a.events.beforeDestroy(); b.events.beforeDestroy();
  assert.equal(listeners.size, 0); assert.equal(a.el.hasAttribute('tabindex'), false);
  console.log(file + ': shortcut routing and cleanup passed');
}
for (const [file, alias] of [['index.js', 'as'], ['app/js/chunk-df089062.js', 'Os']]) {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.indexOf('handleAutoChangeLang(){'), end = source.indexOf('getMirrorSourceFileName()', start);
  const method = source.slice(start, end).replace(/,$/, '');
  function language(tag, config, initial = 'zh', parent) {
    const i18n = { a: { locale: initial } };
    const window = { document: { documentElement: { getAttribute: () => tag } }, siyuan: { config: { lang: config } } };
    window.parent = parent || window;
    vm.runInNewContext(`({${method}}).handleAutoChangeLang()`, { window, [alias]: i18n });
    return i18n.a.locale;
  }
  for (const tag of ['zh_CN', 'zh-CN', 'zh', 'zh-Hans-CN']) assert.equal(language(tag), 'zh');
  for (const tag of ['zh_CHT', 'zh-TW', 'zh-Hant-HK']) assert.equal(language(tag), 'zhtw');
  for (const tag of ['en_US', 'en-US', 'en']) assert.equal(language(tag), 'en');
  assert.equal(language('en-US', 'zh_CN'), 'zh');
  assert.equal(language('', undefined, 'en'), 'en');
  assert.equal(language('', undefined, 'invalid'), 'zh');
  assert.equal(language('', undefined, 'en', { siyuan: { config: { lang: 'zh-CN' } } }), 'zh');
  const blocked = {}; Object.defineProperty(blocked, 'siyuan', { get() { throw new Error('cross origin'); } });
  assert.equal(language('', undefined, 'zh', blocked), 'zh');
  console.log(file + ': language compatibility passed');
}
