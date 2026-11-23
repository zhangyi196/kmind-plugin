const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

for (const [file, className, uiFile] of [
  ['index.js', 'q', 'index.js'],
  ['app/js/chunk-034978b9.js', 'H', 'app/js/chunk-df089062.js']
]) {
  const source = fs.readFileSync(file, 'utf8'), ui = fs.readFileSync(uiFile, 'utf8');
  const start = source.indexOf(`class ${className}{`), end = source.indexOf(`}${className}.ACTIVE_INSTANCE_ID=null;`, start) + 1;
  const document = { body: {} }, listeners = new Set();
  const window = { addEventListener(type, fn) { listeners.add(fn); }, removeEventListener(type, fn) { listeners.delete(fn); }, getComputedStyle() { return {}; } };
  const Command = vm.runInNewContext(source.slice(start, end) + `;${className}`, { document, window });
  Command.prototype.checkKey = (e, key) => e.binding === key;
  function fixture() {
    const events = {}, attributes = new Map();
    const el = {
      contains: target => target === el || target?.canvas === el,
      getClientRects: () => [{}], getBoundingClientRect: () => ({ width: 100, height: 100 }),
      hasAttribute: key => attributes.has(key), setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key),
      addEventListener() {}, removeEventListener() {}, focus() { document.activeElement = el; }
    };
    const textEdit = { isShowTextEdit: () => false }, renderer = { activeNodeList: [{}], textEdit };
    const mindMap = { uid: {}, el, opt: {}, renderer, on(key, fn) { events[key] = fn; } };
    const command = new Command({ mindMap }); mindMap.keyCommand = command;
    command.markAsActive(); command.shouldRespond = true;
    const event = (binding, target = el, extra = {}) => ({ binding, target, key: binding, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra });
    return { command, mindMap, renderer, textEdit, el, events, event };
  }
  const f = fixture(), calls = [];
  const definitions = [
    ['VIEW_ENLARGE', 'Control+='], ['VIEW_NARROW', 'Control+-'], ['VIEW_FIT', 'Control+i'],
    ['SEARCH', 'Control+f'], ['RETURN_CENTER', 'Control+Enter'], ['TOGGLE_READONLY_MODE', 'Control+Alt+r'],
    ['INSERT_NODE', 'Enter'], ['REMOVE_NODE', 'Del'], ['SAVE', 'Control+s']
  ].map(([id, key]) => ({ id, defaultKeys: [key] }));
  for (const key of ['Control+a', 'Control+c', ...definitions.map(def => def.defaultKeys[0])]) f.command.addShortcut(key, () => calls.push(key));
  // Run the shipped manager's permission tagging, including custom key bindings.
  const managerStart = ui.indexOf('captureDefaultShortcutFns(){'), managerEnd = ui.indexOf('}createHandler(', managerStart) + 1;
  const Manager = vm.runInNewContext(`(class {${ui.slice(managerStart, managerEnd)}})`, { gr: { b: definitions }, Dr: definitions });
  const manager = new Manager();
  Object.assign(manager, { mindMap: f.mindMap, defaultFnsByKey: new Map(), handlerByCommand: new Map(), createHandler: id => () => { calls.push(id); if (id === 'TOGGLE_READONLY_MODE') f.mindMap.opt.readonly = false; } });
  manager.captureDefaultShortcutFns(); manager.registerHandlers();
  for (const key of ['Control+a', 'Control+c', 'Control+=', 'Control+-', 'Control+i', 'Control+f', 'Control+Enter']) {
    f.mindMap.opt.readonly = true;
    const count = calls.length, e = f.event(key); f.command.onKeydownCaptureGlobal(e);
    assert.equal(calls.length, count + 1, key); assert.equal(e.prevented, true);
  }
  const toggle = manager.handlerByCommand.get('TOGGLE_READONLY_MODE');
  f.command.addShortcut('Control+Alt+r', toggle);
  f.command.onKeydownCaptureGlobal(f.event('Control+Alt+r')); assert.equal(f.mindMap.opt.readonly, false);
  f.mindMap.opt.readonly = true;
  for (const key of ['Enter', 'Del', 'Control+s']) {
    const count = calls.length, e = f.event(key); f.command.onKeydownCaptureGlobal(e);
    assert.equal(calls.length, count); assert.equal(e.prevented, undefined);
  }
  f.command.addShortcut('CustomSearch', manager.handlerByCommand.get('SEARCH'));
  let count = calls.length; f.command.onKeydownCaptureGlobal(f.event('CustomSearch')); assert.equal(calls.length, count + 1);
  // A mutating command rebound to a normally safe key must remain blocked.
  f.command.removeShortcut('Control+='); f.command.addShortcut('Control+=', manager.handlerByCommand.get('REMOVE_NODE'));
  count = calls.length; f.command.onKeydownCaptureGlobal(f.event('Control+=')); assert.equal(calls.length, count);
  f.mindMap.opt.readonly = false;
  f.command.onKeydownCaptureGlobal(f.event('Del')); assert.equal(calls.length, count + 1);

  const typingStart = source.search(/onKeydown\([et]\)\{if\(!this.mindMap.keyCommand.isActiveForTyping/);
  const typingEnd = source.indexOf('registerTmpShortcut(){', typingStart);
  const Typing = vm.runInNewContext(`(class {${source.slice(typingStart, typingEnd)}})`);
  const typing = new Typing(); let edits = 0;
  Object.assign(typing, { mindMap: f.mindMap, show() { edits++; } });
  for (const keyCode of [65, 49]) typing.onKeydown(f.event('letter', f.el, { keyCode }));
  assert.equal(edits, 2);
  const input = { canvas: f.el, closest() { return input; } };
  typing.onKeydown(f.event('letter', input, { keyCode: 65 })); assert.equal(edits, 2);
  typing.onKeydown(f.event('letter', {}, { keyCode: 65 })); assert.equal(edits, 2);
  f.mindMap.opt.readonly = true; typing.onKeydown(f.event('letter', f.el, { keyCode: 65 })); assert.equal(edits, 2);
  f.mindMap.opt.readonly = false;
  const other = fixture(); typing.onKeydown(f.event('letter', f.el, { keyCode: 65 })); assert.equal(edits, 2);
  f.command.markAsActive();
  f.mindMap.opt.customCheckEnableShortcut = () => false;
  typing.onKeydown(f.event('letter', f.el, { keyCode: 65 })); assert.equal(edits, 2);
  delete f.mindMap.opt.customCheckEnableShortcut;

  // Association labels live outside the canvas; Enter confirms without insertion.
  const lineField = { contains: target => target?.field === lineField };
  let lineSaves = 0;
  const line = { showTextEdit: true, textEditNode: lineField, hideEditTextBox() { this.showTextEdit = false; lineSaves++; } };
  f.mindMap.associativeLine = line;
  const lineTarget = { field: lineField };
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { target: {} }]) {
    const e = f.event('Enter', lineTarget, extra); f.command.onKeydownCaptureGlobal(e); assert.equal(lineSaves, 0); assert.equal(e.prevented, undefined);
  }
  f.command.shouldRespond = false;
  const confirm = f.event('Enter', lineTarget); count = calls.length;
  f.command.onKeydownCaptureGlobal(confirm);
  assert.equal(lineSaves, 1); assert.equal(calls.length, count); assert.equal(confirm.prevented, true);
  assert.equal(document.activeElement, f.el);

  // Exercise actual lifecycle methods repeatedly, including rescale re-registration.
  const lifeStart = source.indexOf('startTextEdit(){'), lifeEnd = source.indexOf('clearCache(){', lifeStart);
  const Lifecycle = vm.runInNewContext(`(class {${source.slice(lifeStart, lifeEnd)}})`);
  const lifecycle = new Lifecycle(); lifecycle.mindMap = f.mindMap;
  const tmpStart = source.indexOf('registerTmpShortcut(){'), tmpEnd = source.indexOf('isShowTextEdit(){', tmpStart);
  const register = vm.runInNewContext(`({${source.slice(tmpStart, tmpEnd)}})`).registerTmpShortcut;
  const editor = { mindMap: f.mindMap, hideEditTextBox() {} };
  const initialEnter = [...f.command.getShortcutFn('Enter')], initialTab = [...f.command.getShortcutFn('Tab')];
  for (let index = 0; index < 50; index++) {
    lifecycle.startTextEdit(); register.call(editor); register.call(editor);
    assert.equal(f.command.getShortcutFn('Enter').length, 1); assert.equal(f.command.getShortcutFn('Tab').length, 1);
    lifecycle.endTextEdit();
    assert.deepEqual([...f.command.getShortcutFn('Enter')], initialEnter);
    assert.deepEqual([...f.command.getShortcutFn('Tab')], initialTab);
  }
  lifecycle.startTextEdit(); f.command.addTemporaryShortcut('Enter', () => {}); lifecycle.endTextEdit();
  assert.deepEqual([...f.command.getShortcutFn('Enter')], initialEnter);
  f.events.beforeDestroy(); other.events.beforeDestroy(); assert.equal(listeners.size, 0);
  console.log(file + ': readonly/custom bindings, direct typing, line labels and 50 edit cycles passed');
}
