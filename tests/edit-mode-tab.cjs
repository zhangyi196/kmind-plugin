const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
for (const [file, name] of [['index.js', 'q'], ['app/js/chunk-034978b9.js', 'H']]) {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.indexOf(`class ${name}{`), end = source.indexOf(`}${name}.ACTIVE_INSTANCE_ID=null;`, start) + 1;
  const listeners = new Set(), document = { body: {} };
  const window = { addEventListener(t, fn) { listeners.add(fn); }, removeEventListener(t, fn) { listeners.delete(fn); }, getComputedStyle() { return {}; } };
  const Command = vm.runInNewContext(source.slice(start, end) + `;${name}`, { document, window });
  Command.prototype.checkKey = (e, key) => e.key === key;
  function method(name, next) {
    // Match the declaration rather than earlier calls in the bundle.
    const declaration = source.indexOf(name + '(){');
    const pos = declaration >= 0 ? declaration : source.indexOf(name + '(e){');
    const finish = source.indexOf(next + '(', pos);
    assert.ok(pos >= 0 && finish > pos);
    return vm.runInNewContext(`({${source.slice(pos, finish)}})`)[name];
  }
  const hidePlain = method('hideEditTextBox', 'getCurrentEditNode');
  for (const shortcut of ['Tab', 'Enter']) {
  const insertCommand = shortcut === 'Tab' ? 'INSERT_CHILD_NODE' : 'INSERT_NODE';
  function scenario(rich = false, backup = true) {
    const events = {}, attrs = new Map(), order = [];
    const node = { text: 'old', children: [] };
    const field = { style: {}, innerHTML: 'new text', contains: t => t?.field === field };
    const target = { field, closest() { return field; } };
    const el = { contains: t => t === el, getClientRects: () => [{}], getBoundingClientRect: () => ({ width: 100, height: 100 }), addEventListener() {}, removeEventListener() {}, hasAttribute: key => attrs.has(key), setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key), focus() { document.activeElement = el; order.push('focus'); } };
    const renderer = { activeNodeList: [node] };
    const map = { uid: {}, el, renderer, opt: {}, on: (key, fn) => { events[key] = fn; }, render() {}, emit(key) { if (key === 'hide_text_edit') renderer.textEditShortcutsBackup = null; }, execCommand(cmd, n, text) {
      if (cmd === 'SET_NODE_TEXT') { n.text = text; order.push('save'); }
      if (cmd === insertCommand) { assert.equal(node.text, 'new text'); node.children.push({}); order.push('insert'); }
    } };
    const textEdit = { mindMap: map, renderer, currentNode: node, textEditNode: field, showTextEdit: true, getEditText: () => 'new text', hideEditTextBox: hidePlain, isShowTextEdit() { return rich ? map.richText.showTextEdit : this.showTextEdit; } };
    renderer.textEdit = textEdit;
    if (rich) {
      // Use the shipped rich-text save method, including its hide_text_edit event.
      const richSource = file === 'index.js' ? source : fs.readFileSync('app/js/chunk-df089062.js', 'utf8');
      const declaration = richSource.match(/hideEditText\(([a-z])\)\{/);
      const a = richSource.indexOf(declaration[0]), b = richSource.indexOf('initQuillEditor()', a);
      const saveRich = vm.runInNewContext(`({${richSource.slice(a, b)}})`).hideEditText;
      map.richText = { mindMap: map, node, textEditNode: field, showTextEdit: true, getEditText: () => 'new text', hideEditText: saveRich };
    }
    if (backup) renderer.textEditShortcutsBackup = { [shortcut]: [() => map.execCommand(insertCommand)] };
    const command = new Command({ mindMap: map });
    command.shouldRespond = false; // Canvas blurs when its external editor gains focus.
    const event = extra => ({ target, key: shortcut, keyCode: shortcut === 'Tab' ? 9 : 13, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra });
    return { command, event, node, map, renderer, order, events, field };
  }
  for (const rich of [false, true]) {
    for (const backup of [false, true]) {
      const state = scenario(rich, backup), e = state.event();
      state.command.onKeydownCaptureGlobal(e);
      assert.equal(state.node.text, 'new text'); assert.equal(state.node.children.length, 1);
      assert.deepEqual(state.order, ['save', 'focus', 'insert']);
      assert.equal(e.prevented, true); assert.equal(e.stopped, true);
      state.events.beforeDestroy();
    }
    for (const extra of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { key: 'Delete', keyCode: 46 }, { target: {} }]) {
      const state = scenario(rich), e = state.event(extra);
      state.command.onKeydownCaptureGlobal(e);
      assert.equal(state.node.children.length, 0); assert.equal(state.node.text, 'old'); assert.equal(e.prevented, undefined);
      state.events.beforeDestroy();
    }
    for (const block of ['readonly', 'paused', 'custom', 'before']) {
      const state = scenario(rich), e = state.event();
      state.map.opt.readonly = block === 'readonly'; state.command.isPause = block === 'paused';
      if (block === 'custom') state.map.opt.customCheckEnableShortcut = () => false;
      if (block === 'before') state.map.opt.beforeShortcutRun = key => { assert.equal(key, shortcut); return true; };
      state.command.onKeydownCaptureGlobal(e);
      assert.equal(state.node.children.length, 0); assert.equal(state.node.text, 'old'); state.events.beforeDestroy();
    }
  }
  }
  assert.equal(listeners.size, 0);
  console.log(file + ': Tab/Enter save plain/rich text and run the matching insertion once; editing guards passed');
}
