// Run: node frontend/utils/importList.test.js
import assert from 'node:assert/strict';
import { filterByName, paginate, selectionKey, toggleSelection, progressText, summaryText } from './importList.js';

const list = Array.from({ length: 23 }, (_, i) => ({ id: `p${i}`, name: i === 5 ? 'Chill Mix' : `List ${i}` }));

// Filter: case-insensitive, trimmed, empty query = everything.
assert.deepEqual(filterByName(list, '  chill ').map(p => p.id), ['p5']);
assert.equal(filterByName(list, '').length, 23);

// Pagination: 10 per page, clamped, empty list has one page.
assert.deepEqual(paginate(list, 1).items.map(p => p.id).slice(0, 2), ['p0', 'p1']);
assert.equal(paginate(list, 3).items.length, 3);
assert.equal(paginate(list, 3).pages, 3);
assert.equal(paginate(list, 9).page, 3);
assert.equal(paginate(list, 0).page, 1);
assert.deepEqual(paginate([], 4), { items: [], page: 1, pages: 1 });

// Selection toggles and keeps other services' picks.
let sel = toggleSelection({}, 'youtube', { id: 'LL', imported_playlist_id: null });
sel = toggleSelection(sel, 'spotify', { id: 'liked', name: 'Liked Songs', imported_playlist_id: 4 });
assert.deepEqual(sel[selectionKey('spotify', 'liked')], { service: 'spotify', id: 'liked', name: 'Liked Songs', imported: true });
assert.equal(sel['youtube:LL'].imported, false);
sel = toggleSelection(sel, 'youtube', { id: 'LL' });
assert.deepEqual(Object.keys(sel), ['spotify:liked']);

// Progress text: batch vs single fallback.
assert.equal(progressText({ done: 3, total: 0, failed: [] }), 'Importing 3/?…');
assert.equal(progressText({ done: 2, total: 9, failed: ['x'], playlist_total: 1 }), 'Importing 2/9… (1 failed)');
assert.equal(
  progressText({ done: 4, total: 10, failed: [], playlist_index: 2, playlist_total: 5, current_name: 'Chill' }),
  'Importing playlist 2/5 (Chill) · song 4/10…',
);

// Summary text.
assert.equal(summaryText({ status: 'error', error: 'boom' }), 'Import failed: boom');
assert.equal(summaryText({ status: 'done', failed: [] }), 'Import finished');
assert.equal(summaryText({ status: 'done', failed: ['a', 'b'] }), 'Import finished: 2 tracks failed');
assert.equal(
  summaryText({
    status: 'done', playlist_total: 3, playlist_ids: [1, 2], songs_done_all: 12, songs_failed_all: 2,
    errors: [{ name: 'Discover Weekly', error: 'nope' }],
  }),
  'Imported 2 playlists (10 songs). 2 failed. Discover Weekly: nope',
);
assert.equal(summaryText({ status: 'done', playlist_total: 2 }), 'Imported 2 playlists (0 songs).');
console.log('importList ok');
