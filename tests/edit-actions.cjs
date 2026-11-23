const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

for (const [file, cls, uiFile] of [
  ['index.js', 'q', 'index.js'],
  ['app/js/chunk-034978b9.js', 'H', 'app/js/chunk-df089062.js']
]) {
  const source = fs.readFileSync(file, 'utf8'), ui = fs.readFileSync(uiFile, 'utf8');
  const document = { body: {} }, listeners = new Set();
  const window = { addEventListener(type, fn) { listeners.add(fn); }, removeEventListener(type, fn) { listeners.delete(fn); }, getComputedStyle: () => ({}) };
  const a = source.indexOf(`class ${cls}{`), b = source.indexOf(`}${cls}.ACTIVE_INSTANCE_ID=null;`, a) + 1;
  const Command = vm.runInNewContext(source.slice(a, b) + `;${cls}`, { window, document });
  Command.prototype.checkKey = (event, key) => event.binding === key;
  function compiledMethod(text, begin, next, name) {
    const start = text.indexOf(begin), end = text.indexOf(next, start);
    assert.ok(start >= 0 && end > start, begin);
    return vm.runInNewContext(`(class {${text.slice(start, end)}})`).prototype[name];
  }
  const hide = compiledMethod(source, 'hideEditTextBox(){', 'getCurrentEditNode(){', 'hideEditTextBox');
  const lifeStart = source.indexOf('startTextEdit(){'), lifeEnd = source.indexOf('clearCache(){', lifeStart);
  const Lifecycle = vm.runInNewContext(`(class {${source.slice(lifeStart, lifeEnd)}})`);
  const registerTemporary = compiledMethod(source, 'registerTmpShortcut(){', 'isShowTextEdit(){', 'registerTmpShortcut');
  const richMatch = ui.match(/hideEditText\(([a-z])\)\{/);
  const richHide = compiledMethod(ui, richMatch[0], 'initQuillEditor(){', 'hideEditText');
  const handlerMatch = ui.match(/createHandler\(([et])\)\{/);
  const createHandler = compiledMethod(ui, handlerMatch[0], 'enterCoreOverride(', 'createHandler');
  const bindings = {
    Tab: 'INSERT_CHILD_NODE', Enter: 'INSERT_NODE', 'Shift+Tab': 'INSERT_PARENT_NODE',
    Insert: 'INSERT_CHILD_NODE', 'Control+s': 'SAVE', 'Control+f': 'SEARCH'
  };
  function setup(rich) {
    const order = [], events = {}, attrs = new Map(), node = { text: 'old text' }, edits = { text: 'latest text' };
    const el = { contains: t => t === el, getClientRects: () => [{}], getBoundingClientRect: () => ({ width: 100, height: 100 }), addEventListener() {}, removeEventListener() {}, hasAttribute: key => attrs.has(key), setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key), focus() { order.push('focus'); document.activeElement = el; } };
    const field = { style: {}, innerHTML: '', contains: t => t?.field === field };
    const renderer = { activeNodeList: [node], startTextEdit: Lifecycle.prototype.startTextEdit, endTextEdit: Lifecycle.prototype.endTextEdit };
    const mindMap = {
      uid: {}, el, renderer, opt: {}, render() {}, on(key, fn) { events[key] = fn; },
      emit(key) { if (key === 'hide_text_edit') renderer.endTextEdit(); },
      getData() { return { root: { data: { text: node.text } } }; },
      execCommand(command, target, text) {
        if (command === 'SET_NODE_TEXT') { target.text = text; order.push('commit'); }
        else { assert.equal(node.text, edits.text); order.push(command); }
      }
    };
    renderer.mindMap = mindMap;
    const textEdit = { mindMap, renderer, currentNode: node, textEditNode: field, showTextEdit: true, getEditText: () => edits.text, hideEditTextBox: hide, isShowTextEdit() { return rich ? mindMap.richText.showTextEdit : this.showTextEdit; } };
    renderer.textEdit = textEdit;
    if (rich) mindMap.richText = { mindMap, node, textEditNode: field, showTextEdit: true, getEditText: () => edits.text, hideEditText: richHide };
    const command = new Command({ mindMap }); mindMap.keyCommand = command;
    const manager = { mindMap, store: {}, bus: { $emit(name) { assert.equal(name, 'show_search'); assert.equal(node.text, edits.text); order.push('SEARCH'); } }, onSave() { assert.equal(mindMap.getData().root.data.text, edits.text); order.push('SAVE'); } };
    for (const [key, id] of Object.entries(bindings)) command.addShortcut(key, createHandler.call(manager, id));
    const event = (key, extra = {}) => {
      const e = { target: { field }, binding: key, key: key.startsWith('Control+') ? key.slice(8) : key === 'Shift+Tab' ? 'Tab' : key, ctrlKey: key.startsWith('Control+'), shiftKey: key === 'Shift+Tab', preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
      return e;
    };
    renderer.startTextEdit(); registerTemporary.call(textEdit);
    command.shouldRespond = false; // The actual editor is outside the canvas.
    return { command, mindMap, renderer, textEdit, node, field, order, event, events, edits };
  }
  const extended = ['Shift+Tab', 'Insert', 'Control+s', 'Control+f'];
  for (const rich of [false, true]) {
    for (const key of extended) {
      const state = setup(rich), e = state.event(key);
      state.command.onKeydownCaptureGlobal(e);
      assert.deepEqual(state.order, ['commit', 'focus', bindings[key]]);
      assert.equal(e.prevented, true); assert.equal(e.stopped, true);
      assert.equal(state.renderer.textEditShortcutsBackup, null);
      assert.equal(state.command.temporaryShortcuts.size, 0);
      state.events.beforeDestroy();
    }
    for (const key of ['Control+s', 'Control+f']) {
      const state = setup(rich), e = state.event(key, { ctrlKey: false, metaKey: true });
      state.command.onKeydownCaptureGlobal(e);
      assert.deepEqual(state.order, ['commit', 'focus', bindings[key]]); state.events.beforeDestroy();
    }
    for (const key of extended) {
      for (const block of ['readonly', 'pause', 'composition', 'custom', 'before', 'outside']) {
        const state = setup(rich), e = state.event(key);
        if (block === 'readonly') state.mindMap.opt.readonly = true;
        if (block === 'pause') state.command.pause();
        if (block === 'composition') e.isComposing = true;
        if (block === 'custom') state.mindMap.opt.customCheckEnableShortcut = () => false;
        if (block === 'before') state.mindMap.opt.beforeShortcutRun = actual => { assert.equal(actual, key); return true; };
        if (block === 'outside') e.target = {};
        state.command.onKeydownCaptureGlobal(e);
        assert.equal(state.node.text, 'old text', key + '/' + block); assert.equal(state.order.length, 0);
        state.events.beforeDestroy();
      }
      const state = setup(rich);
      state.command.removeShortcut(key);
      if (state.renderer.textEditShortcutsBackup) delete state.renderer.textEditShortcutsBackup[key];
      const e = state.event(key); state.command.onKeydownCaptureGlobal(e);
      assert.equal(state.order.length, 0); assert.equal(e.prevented, undefined); state.events.beforeDestroy();
    }
    // Unrelated editor shortcuts continue to reach the editor unchanged.
    for (const extra of [{ key: 'Enter', shiftKey: true }, { key: 'Delete' }, { key: 'ArrowLeft' }, { key: 'c', ctrlKey: true }, { key: 'z', ctrlKey: true }, { key: 'f', ctrlKey: true, shiftKey: true }]) {
      const state = setup(rich), e = state.event('unrelated', extra); state.command.onKeydownCaptureGlobal(e);
      assert.equal(state.order.length, 0); assert.equal(e.prevented, undefined); state.events.beforeDestroy();
    }
  }
  for (const key of ['Control+s', 'Control+f']) {
    const state = setup(false), label = { field: {} };
    state.textEdit.showTextEdit = false;
    state.mindMap.associativeLine = { showTextEdit: true, textEditNode: { contains: t => t === label }, hideEditTextBox() { state.node.text = state.edits.text; state.order.push('commit'); state.renderer.endTextEdit(); } };
    const e = state.event(key, { target: label }); state.command.onKeydownCaptureGlobal(e);
    assert.deepEqual(state.order, ['commit', 'focus', bindings[key]]); state.events.beforeDestroy();
  }
  assert.equal(listeners.size, 0);
  console.log(file + ': Shift+Tab/Insert and Ctrl/Cmd+S/F save current edits before executing configured actions; editor guards passed');
}
