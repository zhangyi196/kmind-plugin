const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
for (const file of ['index.js', 'app/js/chunk-df089062.js']) {
  const source = fs.readFileSync(file, 'utf8'), storage = new Map(), listeners = new Map();
  const window = {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(event) { for (const fn of listeners.get(event.type) || []) fn(event); }
  };
  const localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
  const context = { window, localStorage, CustomEvent: class { constructor(type) { this.type = type; } } };
  const start = source.indexOf('kmindRecentIcons=') + 'kmindRecentIcons='.length;
  const end = source.indexOf('})()', start) + 4;
  const helperSource = source.slice(start, end);
  const recent = vm.runInNewContext(helperSource, context);
  const item = name => ({ id: `status_${name}`, src: `data:image/svg+xml,${name}` });
  const ids = () => Array.from(recent.read(), entry => entry.id);
  let updates = 0;
  const unsubscribe = recent.subscribe(() => updates++);
  for (let i = 0; i < 6; i++) recent.remember(item(i));
  assert.deepEqual(ids(), ['status_5', 'status_4', 'status_3', 'status_2', 'status_1']);
  recent.remember(item(3));
  assert.deepEqual(ids(), ['status_3', 'status_5', 'status_4', 'status_2', 'status_1']);
  assert.equal(updates, 8);
  const reloaded = vm.runInNewContext(helperSource, context);
  assert.equal(reloaded.read()[0].id, 'status_3');
  function node(icons) { return { icons, getData() { return this.icons; }, setIcon(next) { this.icons = next; } }; }
  const a = node(['status_old', 'priority_high']), b = node([]);
  recent.apply([a, b], item('new'), false);
  assert.deepEqual(Array.from(a.icons), ['status_new', 'priority_high']);
  assert.deepEqual(Array.from(b.icons), ['status_new']);
  recent.apply([a, b], item('new'), false);
  assert.deepEqual(Array.from(a.icons), ['priority_high']);
  assert.deepEqual(Array.from(b.icons), []);
  recent.apply([b], item('blocked'), true); assert.equal(b.icons.length, 0);
  const picker = { activeNodes: [b], nodeIconList: [{ type: 'status', list: [{ name: 'star', icon: '<svg viewBox="0 0 24 24"></svg>' }] }] };
  recent.fromPicker(picker, 'status', 'star'); assert.equal(ids()[0], 'status_star');
  assert.ok(recent.read()[0].src.startsWith('data:image/svg+xml;'));
  b.icons = ['status_star']; recent.remember(item('another'));
  recent.fromPicker(picker, 'status', 'star'); assert.equal(ids()[0], 'status_another');
  recent.fromPicker({ ...picker, activeNodes: [] }, 'status', 'star'); assert.equal(ids()[0], 'status_another');
  recent.remember({ id: 'status_bad', src: 'javascript:alert(1)' }); assert.equal(ids()[0], 'status_another');
  const key = 'kmind.recentNodeIcons.v1';
  storage.set(key, 'invalid json'); window.dispatchEvent({ type: 'storage', key }); assert.equal(recent.read().length, 0);
  storage.set(key, JSON.stringify([item('shared')])); window.dispatchEvent({ type: 'storage', key }); assert.equal(ids()[0], 'status_shared');
  localStorage.setItem = () => { throw Error('storage unavailable'); };
  recent.remember(item('memory')); assert.equal(ids()[0], 'status_memory');
  unsubscribe(); assert.equal(listeners.get('storage').size, 0); assert.equal(listeners.get('kmind:recent-node-icons').size, 0);
  // Run the actual compiled toolbar renderer and inspect its quick-icon controls.
  const renderName = file === 'index.js' ? 'Iu' : 'lp';
  const renderStart = source.indexOf(renderName + '=function(){', end) + renderName.length + 1;
  const renderEnd = source.indexOf('},', source.indexOf('],1)', renderStart));
  // The render function ends just before its static-render-functions array.
  const renderTail = /},\w+=\[\],/.exec(source.slice(renderStart));
  assert.ok(renderTail);
  const render = vm.runInNewContext('(' + source.slice(renderStart, renderStart + renderTail.index + 1) + ')');
  function element(tag, data, children) { return { tag, data: data || {}, children: children || [] }; }
  const state = { showToolbar: true, isMobile: false, globalConfig: {}, style: { left: '100px', top: '100px' }, readonly: false, activeNodes: [b], recentIcons: [item('memory')], buttonList: [], handleRecentIcon(selected) { this.clicked = selected; } };
  const view = { _self: { _c: element, _setupProxy: state }, _e: () => null, _l: (list, fn) => list.map(fn), $t: key => key, showAddNodeBtn: false };
  const tree = render.call(view), row = tree.children.find(child => child?.data?.staticClass === "recent-node-icons");
  assert.equal(row.data.staticClass, 'recent-node-icons');
  assert.equal(row.children.length, 1); assert.equal(row.children[0].tag, 'button');
  row.children[0].data.on.click({ stopPropagation() {} }); assert.equal(state.clicked.id, 'status_memory');
  state.readonly = true; assert.equal(render.call(view).children[0], null);
  state.readonly = false; state.recentIcons = []; assert.equal(render.call(view).children[0], null);
  assert.equal((source.match(/kmindRecentIcons.fromPicker\(this,/g) || []).length, 2);
  console.log(`${file}: recent icons, persistence, family replacement, multi-selection, picker tracking, cleanup and toolbar rendering passed`);
}
