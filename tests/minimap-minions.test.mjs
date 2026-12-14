import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { drawMinimap, minionMarker } from '../dist/minimap.js';

function makeContext(operations = []) {
  return {
    globalAlpha: 1,
    setTransform(...args) { operations.push({ type: 'setTransform', args }); },
    drawImage(...args) { operations.push({ type: 'drawImage', args }); },
    fillRect(...args) {
      operations.push({ type: 'fillRect', args, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
    },
    strokeRect(...args) {
      operations.push({
        type: 'strokeRect', args, strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth, globalAlpha: this.globalAlpha,
      });
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    setLineDash() {},
  };
}

const previousDocument = globalThis.document;
globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas');
    const context = makeContext();
    return { width: 0, height: 0, getContext: () => context };
  },
};
after(() => {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
});

function renderMinions(entities, size = 172) {
  const operations = [];
  const context = makeContext(operations);
  const canvas = { width: size, height: size, getContext: () => context };
  const world = { player: { team: 'blue' }, camps: [], entities, time: 0 };
  drawMinimap(canvas, world, null);
  return operations;
}

function minionDraws(operations) {
  return operations.filter(operation => operation.type === 'fillRect');
}

test('friendly minion remains visible when its visibleTo flag is false', () => {
  const operations = renderMinions([{
    type: 'minion', team: 'blue', alive: true,
    visibleTo: { blue: false }, x: 0, y: 0,
  }]);
  assert.equal(minionDraws(operations).length, 1);
});

test('enemy minion follows visibleToTeam visibility', () => {
  const hidden = renderMinions([{
    type: 'minion', team: 'red', alive: true,
    visibleTo: { blue: false }, x: 0, y: 0,
  }]);
  const visible = renderMinions([{
    type: 'minion', team: 'red', alive: true,
    visibleTo: { blue: true }, x: 0, y: 0,
  }]);
  assert.equal(minionDraws(hidden).length, 0);
  assert.equal(minionDraws(visible).length, 1);
});

test('172px minimap uses a 3.2px fill square with a dark 0.8px outline', () => {
  const marker = minionMarker('blue', 172);
  assert.equal(marker.side, 3.2);
  assert.equal(minionMarker('blue', 86).side, 3.2);
  assert.equal(minionMarker('blue', 344).side, 6.4);
  const operations = renderMinions([{
    type: 'minion', team: 'blue', alive: true, x: 0, y: 0,
  }]);
  const fill = minionDraws(operations)[0];
  const outline = operations.find(operation => operation.type === 'strokeRect');
  assert.ok(fill);
  assert.ok(outline);
  assert.equal(fill.args[2], 3.2);
  assert.equal(fill.args[3], 3.2);
  assert.equal(outline.strokeStyle, 'rgba(6, 10, 22, 0.95)');
  assert.equal(outline.lineWidth, 0.8);
  assert.equal(marker.side + outline.lineWidth, 4);
});
