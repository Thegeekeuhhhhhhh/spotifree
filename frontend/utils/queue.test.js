// Run: node frontend/utils/queue.test.js
import assert from 'node:assert/strict';
import { nextIndex, prevIndex } from './queue.js';

assert.equal(nextIndex(0, -1, false), -1);
assert.equal(nextIndex(3, -1, false), 0);
assert.equal(nextIndex(3, 1, false), 2);
assert.equal(nextIndex(3, 2, false), 0);
assert.equal(nextIndex(1, 0, true), 0);
const seq = [0.1, 0.5, 0.9];
assert.equal(nextIndex(3, 0, true, () => seq.shift()), 1); // skips the current index 0
assert.equal(prevIndex(3, 0), 2);
assert.equal(prevIndex(3, 2), 1);
assert.equal(prevIndex(0, -1), -1);
console.log('queue ok');
