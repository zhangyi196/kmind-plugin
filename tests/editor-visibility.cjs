const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

for (const [file, cls, uiFile, arg, sourceArg] of [
  ['index.js', 'q', 'index.js', 'e', 't'],
  ['app/js/chunk-034978b9.js', 'H', 'app/js/chunk-df089062.js', 't', 'e']
]) {
  const code = fs.readFileSync(file, 'utf8'), ui = fs.readFileSync(uiFile, 'utf8');
  const handlers = new Map(), frames = new Map(), timers = new Map(), observers = [];
  let serial = 0;
  function surface() { return { addEventListener(key, fn) { if (!handlers.has(key)) handlers.set(key, new Set()); handlers.get(key).add(fn); }, removeEventListener(key, fn) { handlers.get(key)?.delete(fn); } }; }
  const document = { ...surface(), body: {}, hidden: false }, window = { ...surface(), getComputedStyle: () => ({}) };
  class Observer { constructor(callback) { this.callback = callback; this.stopped = false; observers.push(this); } observe() {} disconnect() { this.stopped = true; } }
  const context = {
    window, document, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame(fn) { const id = ++serial; frames.set(id, fn); return id; }, cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; }, clearTimeout(id) { timers.delete(id); },
    i: { a: { CHANGE_THEME: 'theme' } }, n: { a: { CHANGE_THEME: 'theme' } }
  };
  const start = code.indexOf(`class ${cls}{`), end = code.indexOf(`}${cls}.ACTIVE_INSTANCE_ID=null;`, start) + 1;
  const Command = vm.runInNewContext(code.slice(start, end) + `;${cls}`, context);
  function extract(text, begin, next, name) {
    const a = text.indexOf(begin), b = text.indexOf(next, a);
    assert.ok(a >= 0 && b > a, begin);
    return vm.runInNewContext(`(class {${text.slice(a, b)}})`, context).prototype[name];
  }
  const hide = extract(code, 'hideEditTextBox(){', 'getCurrentEditNode(){', 'hideEditTextBox');
  const plainPosition = extract(code, 'updateTextEditNode(){if(this.mindMap.keyCommand.deferHiddenRender())return;if(this.mindMap.richText)', 'getBackground(', 'updateTextEditNode');
  const richPosition = extract(ui, 'updateTextEditNode(){if(this.mindMap.keyCommand.deferHiddenRender())return;if(!this.node)', 'removeTextEditEl(){', 'updateTextEditNode');
  const richMatch = ui.match(/hideEditText\(([et])\)\{/);
  const richHide = extract(ui, richMatch[0], 'initQuillEditor(){', 'hideEditText');
  const render = extract(code, `render(${arg}=(()=>{}),${sourceArg}){`, 'resetUnExpandNodeStyle(){', 'render');
  const liveMatch = code.match(/onNodeTextEditChange\(\{node:[et],text:[et]\}\)\{/);
  const live = extract(code, liveMatch[0], 'forceLoadNode(', 'onNodeTextEditChange');
  function dispatch(name, target = {}, extra = {}) { for (const fn of [...handlers.get(name) || []]) fn({ target, ...extra }); }
  function flush(queue) { const batch = [...queue.values()]; queue.clear(); for (const fn of batch) fn(); }
  function fixture(rich) {
    const state = { visible: true, saves: 0, layouts: 0, resizes: 0, measures: 0 }, events = {}, attributes = new Map();
    const field = { style: {}, innerHTML: 'original', contains: target => target === field || target?.field === field };
    const el = {
      parentElement: null, contains: target => target === el || target?.canvas === el,
      getClientRects: () => state.visible ? [{}] : [],
      getBoundingClientRect: () => ({ width: state.visible ? 800 : 0, height: state.visible ? 600 : 0 }),
      hasAttribute: key => attributes.has(key), setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key),
      addEventListener() {}, removeEventListener() {}, focus() { document.activeElement = el; }
    };
    const node = { text: 'original', width: 120, height: 20, createTextNode(text) { assert.ok(state.visible && !document.hidden, 'hidden text must never be measured'); state.measures++; return { width: text.length * 10, height: 20 }; }, getNodeRect() { return this._textData; }, layout() {} };
    const root = { render(callback) { callback(); } };
    const renderer = {
      activeNodeList: [node], nodeCache: {}, lastNodeCache: {}, renderTree: {},
      emitNodeActiveEvent() {}, clearActiveNodeList() {},
      layout: { doLayout(callback) { node._textData = node.createTextNode(node.text); node.width = node._textData.width; state.layouts++; callback(root); } }
    };
    const map = {
      uid: {}, el, renderer, opt: {}, on(key, fn) { events[key] = fn; },
      emit() {}, execCommand(command, target, text) { if (command === 'SET_NODE_TEXT') { target.text = text; state.saves++; this.render(); } },
      render(callback) { render.call(renderer, callback); }, resize() { assert.ok(state.visible && !document.hidden); state.resizes++; },
      reRender(callback) { render.call(renderer, callback); }
    };
    renderer.mindMap = map;
    const edit = {
      mindMap: map, renderer, showTextEdit: true, currentNode: node, textEditNode: field,
      getEditText: () => field.innerHTML, hideEditTextBox: hide,
      isShowTextEdit() { return rich ? map.richText.showTextEdit : this.showTextEdit; }, updateTextEditNode() {}
    };
    renderer.textEdit = edit;
    if (rich) map.richText = { mindMap: map, node, textEditNode: field, showTextEdit: true, getEditText: () => field.innerHTML, hideEditText: richHide };
    const command = new Command({ mindMap: map }); map.keyCommand = command;
    return { state, field, el, node, renderer, edit, map, command, events };
  }
  for (const rich of [false, true]) {
    // Native blur/focus events reach window capture listeners even for child elements.
    // Double-clicking transfers focus from the canvas into the node editor.
    const focus = fixture(rich); focus.field.innerHTML = 'double-click draft';
    dispatch('blur', focus.el, { relatedTarget: focus.field });
    dispatch('focus', focus.field, { relatedTarget: focus.el });
    dispatch('focusin', focus.field); flush(frames);
    assert.equal(focus.state.saves, 0, 'opening the editor must not commit and close it');
    assert.equal(focus.edit.isShowTextEdit(), true, 'editor remains open after double-click focus');
    // Selection/formatting focus transitions within editor UI also keep editing active.
    dispatch('blur', focus.field, { relatedTarget: { field: focus.field } });
    dispatch('focusin', { field: focus.field });
    assert.equal(focus.state.saves, 0);
    // Real window blur still commits the draft once.
    dispatch('blur', window);
    assert.equal(focus.node.text, 'double-click draft'); assert.equal(focus.state.saves, 1);
    assert.equal(focus.edit.isShowTextEdit(), false); focus.events.beforeDestroy();
    // Clicking another document commits the edit while the canvas is still visible.
    const f = fixture(rich); f.field.innerHTML = 'before switching tabs';
    dispatch('pointerdown', { field: f.field }); assert.equal(f.state.saves, 0);
    dispatch('pointerdown', { closest: () => ({ className: 'richTextToolbar' }) }); assert.equal(f.state.saves, 0);
    dispatch('pointerdown', {});
    assert.equal(f.node.text, 'before switching tabs'); assert.equal(f.state.saves, 1); assert.equal(f.edit.isShowTextEdit(), false);
    f.state.visible = false; f.command.checkEditorVisibility();
    const width = f.node.width; let completed = 0;
    live.call(f.renderer, { node: f.node, text: 'must not measure this hidden draft' });
    render.call(f.renderer, () => completed++);
    assert.equal(f.node.width, width); assert.equal(completed, 0);
    plainPosition.call(f.edit); if (rich) richPosition.call(f.map.richText);
    f.state.visible = true; f.command.checkEditorVisibility();
    assert.equal(completed, 1); assert.equal(f.node.width, f.node.text.length * 10); assert.equal(f.state.resizes, 1);
    assert.equal(f.edit.isShowTextEdit(), false); f.events.beforeDestroy();

    // Keyboard tab switches can hide the editor before pointer/focus events arrive.
    const hidden = fixture(rich); hidden.field.innerHTML = 'draft saved after hiding'; hidden.state.visible = false;
    hidden.command.checkEditorVisibility();
    assert.equal(hidden.node.text, 'draft saved after hiding'); assert.equal(hidden.state.saves, 1); assert.equal(hidden.state.measures, 0);
    hidden.state.visible = true; hidden.command.checkEditorVisibility();
    assert.equal(hidden.node.width, hidden.node.text.length * 10); hidden.events.beforeDestroy();

    // Composition must finish, including its final input event, before commit.
    const ime = fixture(rich); dispatch('compositionstart', ime.field);
    ime.field.innerHTML = 'unfinished'; dispatch('pointerdown', {}); ime.state.visible = false; ime.command.checkEditorVisibility();
    assert.equal(ime.state.saves, 0);
    dispatch('compositionend', ime.field); ime.field.innerHTML = '完成的中文'; flush(timers);
    assert.equal(ime.node.text, '完成的中文'); assert.equal(ime.state.saves, 1); assert.equal(ime.state.measures, 0);
    ime.state.visible = true; flush(frames); assert.equal(ime.node.width, ime.node.text.length * 10); ime.events.beforeDestroy();

    // Whole-window visibility changes also suppress layout and recover cleanly.
    const page = fixture(rich); page.field.innerHTML = 'window draft'; document.hidden = true;
    dispatch('visibilitychange'); assert.equal(page.node.text, 'window draft'); assert.equal(page.state.measures, 0);
    document.hidden = false; dispatch('visibilitychange'); flush(frames);
    assert.equal(page.node.width, page.node.text.length * 10); page.events.beforeDestroy();
  }
  // No stale resize/frame/composition work is allowed after destruction.
  const destroyed = fixture(false); dispatch('compositionstart', destroyed.field); dispatch('pointerdown', {}); dispatch('compositionend', destroyed.field);
  observers.filter(observer => !observer.stopped).forEach(observer => observer.callback());
  destroyed.events.beforeDestroy(); flush(timers); flush(frames);
  assert.equal(destroyed.state.layouts, 0); assert.equal(destroyed.state.saves, 0);
  assert.equal([...handlers.values()].reduce((sum, set) => sum + set.size, 0), 0);
  assert.ok(observers.every(observer => observer.stopped));
  console.log(file + ': tab-switch commits, hidden geometry guards, visible layout recovery, IME completion and cleanup passed');
}
