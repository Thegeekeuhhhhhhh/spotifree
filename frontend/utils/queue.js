// Play queue, as pure functions over:
// { context: [Track] the list playback started from, in its original order,
//   order: [int] play order as indexes into context, pos: int position in order of the last context track played,
//   manual: [Track] "Play next" / "Add to queue" tracks, played before the rest of context,
//   shuffle: bool, current: Track|null, name: string context name shown in the queue panel }
// Lists in the panel: 'manual' (Next in queue) and 'next' (Next up = order after pos).
export const emptyQueue = { context: [], order: [], pos: -1, manual: [], shuffle: false, current: null, name: '' };

const shuffled = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Shuffles the upcoming part of order, or puts it back in list order starting after the current track.
export function setShuffle(q, shuffle, random = Math.random) {
  const rest = q.order.slice(q.pos + 1);
  const c = q.order[q.pos] ?? -1;
  const n = q.context.length;
  const key = i => (c < 0 ? i : (i - c + n) % n);
  const upcoming = shuffle ? shuffled(rest, random) : rest.sort((a, b) => key(a) - key(b));
  return { ...q, shuffle, order: [...q.order.slice(0, q.pos + 1), ...upcoming] };
}

// Start playing context[start]; keeps the manual queue and the shuffle setting.
export function playContext(q, context, start, name = '', random = Math.random) {
  const all = context.map((_, i) => i);
  const order = q.shuffle ? [start, ...all.filter(i => i !== start)] : all;
  const pos = q.shuffle ? 0 : start;
  return setShuffle({ ...q, context, order, pos, current: context[start] ?? null, name }, q.shuffle, random);
}

export const upcoming = (q) => q.order.slice(q.pos + 1).map(i => q.context[i]);

// Manual tracks first, then the next context track (wraps around).
export function next(q) {
  if (q.manual.length) return { ...q, current: q.manual[0], manual: q.manual.slice(1) };
  if (!q.order.length) return q;
  const pos = (q.pos + 1) % q.order.length;
  return { ...q, pos, current: q.context[q.order[pos]] };
}

export function prev(q) {
  if (!q.order.length) return q;
  // If a manual track is playing, "previous" is the context track played before it.
  const step = q.current?.id === q.context[q.order[q.pos]]?.id ? 1 : 0;
  const pos = (q.pos - step + q.order.length) % q.order.length;
  return { ...q, pos, current: q.context[q.order[pos]] };
}

// Play `track` again (from history), keeping the queue position in sync when it is part of the context.
export function jumpTo(q, track) {
  const p = q.order.findIndex(i => q.context[i].id === track.id);
  return { ...q, current: track, pos: p >= 0 ? p : q.pos };
}

// Play row `index` of a panel list; earlier manual tracks are dropped, earlier "next up" tracks are skipped.
export const jump = (q, list, index) => (list === 'manual'
  ? { ...q, current: q.manual[index], manual: q.manual.slice(index + 1) }
  : { ...q, pos: q.pos + 1 + index, current: q.context[q.order[q.pos + 1 + index]] });

export const playNext = (q, track) => ({ ...q, manual: [track, ...q.manual] });
export const addToQueue = (q, track) => ({ ...q, manual: [...q.manual, track] });
export const clearManual = (q) => ({ ...q, manual: [] });

export const remove = (q, list, index) => (list === 'manual'
  ? { ...q, manual: q.manual.filter((_, i) => i !== index) }
  : { ...q, order: q.order.filter((_, i) => i !== q.pos + 1 + index) });

// Move a row; `to.index` is the drop position in the target list as shown before the move.
export function move(q, from, to) {
  const index = from.list === to.list && from.index < to.index ? to.index - 1 : to.index;
  const ctx = from.list === 'next' ? q.order[q.pos + 1 + from.index] : undefined;
  const track = from.list === 'manual' ? q.manual[from.index] : q.context[ctx];
  const r = remove(q, from.list, from.index);
  if (to.list === 'manual') return { ...r, manual: r.manual.toSpliced(index, 0, track) };
  const context = ctx === undefined ? [...r.context, track] : r.context;
  return { ...r, context, order: r.order.toSpliced(r.pos + 1 + index, 0, ctx ?? r.context.length) };
}

// Swap a track for its updated copy (e.g. after it was downloaded).
export function replaceTrack(q, id, track) {
  const swap = t => (t.id === id ? track : t);
  return { ...q, context: q.context.map(swap), manual: q.manual.map(swap), current: q.current && swap(q.current) };
}

// Parse a saved queue; anything malformed gives an empty queue.
export function restore(text) {
  try {
    const q = { ...emptyQueue, ...JSON.parse(text) };
    const valid = Array.isArray(q.context) && Array.isArray(q.manual) && Array.isArray(q.order)
      && Number.isInteger(q.pos) && q.pos < q.order.length && q.order.every(i => q.context[i]);
    return valid ? q : emptyQueue;
  } catch {
    return emptyQueue;
  }
}
