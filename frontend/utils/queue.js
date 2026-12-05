// Index of the track to play after `current` (-1 = nothing playing). Wraps around; shuffle never repeats the current track.
export function nextIndex(length, current, shuffle, random = Math.random) {
  if (length === 0) return -1;
  if (shuffle && length > 1) {
    let i;
    do i = Math.floor(random() * length); while (i === current);
    return i;
  }
  return (current + 1) % length;
}

export const prevIndex = (length, current) => (length === 0 ? -1 : (current - 1 + length) % length);
