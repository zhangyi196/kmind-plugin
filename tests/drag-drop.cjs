const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const constants = { LAYOUT: { LOGICAL_STRUCTURE: 'logical', MIND_MAP: 'mind', ORGANIZATION_STRUCTURE: 'org' }, LAYOUT_GROW_DIR: { TOP: 'top', BOTTOM: 'bottom', LEFT: 'left', RIGHT: 'right' } };
for (const file of ['index.js', 'app/js/chunk-37cf6f14.js']) {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.lastIndexOf('class ', source.indexOf('this.checkDragOffset='));
  const end = source.indexOf('.instanceName=', start);
  const body = source.slice(start, end), name = body.match(/^class (\w+)/)[1];
  const dependency = { a: class {}, K: (node, list) => list.indexOf(node) };
  const Drag = vm.runInNewContext(`${body};${name}`, { i: dependency, r: dependency, o: { a: constants } });
  function node(left = 100, top = 100, width = 240, height = 80) {
    return { left, top, width, height, layerIndex: 1, children: [], nodeData: { data: {} }, getData: key => key === 'uid' ? 'target' : false };
  }
  function fixture(scale = 1) {
    const drag = Object.create(Drag.prototype);
    Object.assign(drag, {
      mindMap: { opt: { layout: 'logical' }, execCommand() {} },
      drawTransform: { scaleX: scale, scaleY: scale, translateX: 55, translateY: 35 },
      minOffset: 10, placeholderWidth: 50, placeholderHeight: 10,
      overlapNode: null, prevNode: null, nextNode: null,
      getNewChildNodeDir: () => 'right', setPlaceholderRect(rect) { this.preview = rect; }
    });
    return drag;
  }
  function hit(drag, target, x, y, siblings = [target], horizontal = false) {
    drag.overlapNode = drag.prevNode = drag.nextNode = null;
    drag.mouseMoveX = x; drag.mouseMoveY = y;
    drag[horizontal ? 'handleHorizontalCheck' : 'handleVerticalCheck'](target, siblings);
  }
  for (const scale of [0.25, 0.5, 1, 2]) {
    for (const size of [[240, 80], [400, 600]]) {
      const drag = fixture(scale), target = node(100, 100, ...size), rect = drag.getNodeRect(target);
      const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
      // Fixed screen-space tolerance, for both text and large image nodes.
      hit(drag, target, cx, rect.bottom + 24); assert.equal(drag.prevNode, target);
      hit(drag, target, rect.left - 20, rect.bottom + 24); assert.equal(drag.prevNode, target);
      hit(drag, target, cx, rect.top - 24); assert.equal(drag.nextNode, target);
      hit(drag, target, cx, rect.bottom - Math.min((rect.bottom - rect.top) / 8, 12)); assert.equal(drag.prevNode, target);
      hit(drag, target, cx, cy); assert.equal(drag.overlapNode, target);
      hit(drag, target, cx, rect.bottom + 33); assert.equal(drag.prevNode, null); assert.equal(drag.overlapNode, null);
      hit(drag, target, rect.left - 25, cy); assert.equal(drag.overlapNode, null);
      hit(drag, target, rect.right + 24, cy, [target], true); assert.equal(drag.prevNode, target);
      hit(drag, target, rect.left - 24, cy, [target], true); assert.equal(drag.nextNode, target);
      hit(drag, target, cx, cy, [target], true); assert.equal(drag.overlapNode, target);
    }
  }
  {
    const drag = fixture(), first = node(), second = node(100, 184), list = [first, second];
    const rect = drag.getNodeRect(first);
    // A narrow gap must retain usable halves instead of being discarded.
    assert.equal(drag.getNodeDistanceToSiblingNode(list, first, rect, 'v').nextBrotherOffset, 2);
    hit(drag, first, rect.left + 50, rect.bottom + 1, list); assert.equal(drag.prevNode, first);
    hit(drag, second, rect.left + 50, rect.bottom + 3, list); assert.equal(drag.nextNode, second);
    first.isRoot = true;
    hit(drag, first, rect.left + 50, rect.top + 1); assert.equal(drag.overlapNode, first);
  }
  const idle = fixture(); idle.isDragging = false; idle.checkOverlapNode();
  // Release coordinates must replace the last throttled hover coordinates.
  const drag = fixture(), target = node(), rect = drag.getNodeRect(target), commands = [];
  Object.assign(drag, {
    isMousedown: true, isDragging: true, beingDragNodeList: [node()], nodeList: [target],
    placeholder: { size() {} }, placeHolderLine: { hide() {} }, removeExtraLines() {},
    handleLogicalStructure(n) { this.handleVerticalCheck(n, [n]); },
    checkOverlapNodeNow: Drag.prototype.checkOverlapNode.bind(drag),
    clearCreateRootTimer() {}, removeNodeActive() {}, restoreDraggingNodes() {}, removeCloneNode() {}, reset() {}
  });
  drag.mindMap.toPos = (x, y) => ({ x: x - 10, y: y - 20 });
  drag.mindMap.draw = { transform: () => drag.drawTransform };
  drag.mindMap.execCommand = (...args) => commands.push(args);
  drag.mindMap.render = () => {};
  drag.onMouseup({ clientX: rect.left + 60 + 10, clientY: rect.bottom + 24 + 20 });
  assert.equal(commands[0]?.[0], 'INSERT_AFTER'); assert.equal(commands[0]?.[2], target);
  console.log(`${file}: hit areas, zoom, image sizes, tight gaps and final drop passed`);
}

