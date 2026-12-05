// Run: node frontend/utils/queue.test.js
import assert from 'node:assert/strict';
import {
  emptyQueue, playContext, upcoming, next, prev, jumpTo, jump, playNext, addToQueue, clearManual,
  remove, move, setShuffle, replaceTrack, restore,
} from './queue.js';

const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((title, i) => ({ id: i + 1, title }));
const list = [a, b, c, d];
const titles = (tracks) => tracks.map(t => t.title).join('');
const noShuffle = () => assert.fail('random used');
const reverse = () => 0.999; // Fisher-Yates with random ~1 keeps the order
const zero = () => 0; // ...and with 0 it moves things around

// Context playback, wrap-around, previous.
let q = playContext(emptyQueue, list, 1, 'Mix', noShuffle);
assert.equal(q.current, b);
assert.equal(q.name, 'Mix');
assert.equal(titles(upcoming(q)), 'cd');
q = next(next(q));
assert.equal(q.current, d);
q = next(q);
assert.equal(q.current, a); // wraps
assert.equal(prev(q).current, d);
assert.equal(next(emptyQueue), emptyQueue);
assert.equal(prev(emptyQueue), emptyQueue);

// Manual queue plays first, then the context continues where it was.
q = playContext(emptyQueue, list, 0, '', noShuffle);
q = addToQueue(playNext(addToQueue(q, e), c), b); // manual: c e b
assert.equal(titles(q.manual), 'ceb');
q = next(q);
assert.equal(q.current, c);
assert.equal(prev(q).current, a); // previous from a manual track = last context track
q = next(next(q));
assert.equal(q.current, b);
assert.equal(q.manual.length, 0);
q = next(q);
assert.equal(q.current, b); // context: after a comes b
assert.equal(titles(clearManual(addToQueue(q, e)).manual), '');

// Starting another list keeps the manual queue.
q = playContext(addToQueue(emptyQueue, e), list, 2, '', noShuffle);
assert.equal(titles(q.manual), 'e');

// Shuffle: clicked track first, all others upcoming; off restores list order after the current track.
q = playContext({ ...emptyQueue, shuffle: true }, list, 2, '', zero);
assert.equal(q.current, c);
assert.equal(upcoming(q).length, 3);
assert.notEqual(titles(upcoming(q)), 'dab');
assert.equal(titles(upcoming(setShuffle(q, false))), 'dab');
q = setShuffle(playContext(emptyQueue, list, 0, '', noShuffle), true, reverse);
assert.equal(q.shuffle, true);
assert.equal(q.current, a);
assert.equal(titles(upcoming(q)).length, 3);

// Jumps, history.
q = playContext(addToQueue(addToQueue(emptyQueue, e), d), list, 0, '', noShuffle);
assert.equal(jump(q, 'manual', 1).current, d);
assert.equal(jump(q, 'manual', 1).manual.length, 0);
const j = jump(q, 'next', 1);
assert.equal(j.current, c);
assert.equal(titles(upcoming(j)), 'd');
assert.equal(titles(upcoming(jumpTo(j, a))), 'bcd');
assert.equal(jumpTo(j, e).pos, j.pos); // not in context: position kept

// Remove and move within / between lists.
q = playContext(addToQueue(addToQueue(emptyQueue, e), b), list, 0, '', noShuffle); // manual e b, next b c d
assert.equal(titles(remove(q, 'manual', 0).manual), 'b');
assert.equal(titles(upcoming(remove(q, 'next', 1))), 'bd');
assert.equal(titles(upcoming(move(q, { list: 'next', index: 0 }, { list: 'next', index: 3 }))), 'cdb');
assert.equal(titles(upcoming(move(q, { list: 'next', index: 2 }, { list: 'next', index: 0 }))), 'dbc');
assert.equal(titles(move(q, { list: 'manual', index: 1 }, { list: 'manual', index: 0 }).manual), 'be');
let m = move(q, { list: 'manual', index: 0 }, { list: 'next', index: 1 });
assert.equal(titles(m.manual), 'b');
assert.equal(titles(upcoming(m)), 'becd');
assert.equal(titles(upcoming(setShuffle(m, false))), 'bcde'); // inserted tracks go last when list order is restored
m = move(q, { list: 'next', index: 2 }, { list: 'manual', index: 1 });
assert.equal(titles(m.manual), 'edb');
assert.equal(titles(upcoming(m)), 'bc');

// Downloaded copies replace their placeholders everywhere.
const b2 = { ...b, downloaded: true };
const r = replaceTrack({ ...q, current: b }, b.id, b2);
assert.equal(r.current, b2);
assert.equal(r.manual[1], b2);
assert.equal(r.context[1], b2);

// Persistence.
assert.deepEqual(restore(JSON.stringify(q)), q);
assert.deepEqual(restore(null), emptyQueue);
assert.deepEqual(restore('{'), emptyQueue);
assert.deepEqual(restore('{"order":[5],"pos":0}'), emptyQueue);
console.log('queue ok');
