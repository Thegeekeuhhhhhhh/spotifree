// Pure helpers for the account-playlist picker in the Import modal and the import progress text.
export const SERVICE_NAMES = { youtube: 'YouTube', spotify: 'Spotify' };
export const PAGE_SIZE = 10;
// User's own OAuth app values override the keys built into the app (`builtin`).
export const hasOwnKeys = (key, s) => Boolean(key === 'youtube' ? s?.google_client_id || s?.google_client_secret_set : s?.spotify_client_id);

export const MAX_BATCH = 50; // POST /import/batch accepts 1..50 items

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const filterByName = (list, query) => {
  const q = query.trim().toLowerCase();
  return q ? list.filter(p => p.name.toLowerCase().includes(q)) : list;
};

// Clamps `page` (1-based) into range; an empty list still has 1 page.
export const paginate = (list, page, size = PAGE_SIZE) => {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { items: list.slice((current - 1) * size, current * size), page: current, pages };
};

// Selection = { "<service>:<id>": {service, id, name, imported} }, so it survives paging, tabs and search.
export const selectionKey = (service, id) => `${service}:${id}`;

export const toggleSelection = (selected, service, playlist) => {
  const key = selectionKey(service, playlist.id);
  const next = { ...selected };
  if (key in next) delete next[key];
  else next[key] = { service, id: playlist.id, name: playlist.name, imported: playlist.imported_playlist_id != null };
  return next;
};

// Fields added for batch imports may be missing (older backend, single import): fall back to the single-playlist text.
export const progressText = (job) => {
  const songs = `${job.done ?? 0}/${job.total || '?'}`;
  const failed = job.failed?.length ? ` (${job.failed.length} failed)` : '';
  if (!(job.playlist_total > 1)) return `Importing ${songs}…${failed}`;
  const name = job.current_name ? ` (${job.current_name})` : '';
  return `Importing playlist ${job.playlist_index ?? '?'}/${job.playlist_total}${name} · song ${songs}…${failed}`;
};

export const summaryText = (job) => {
  if (job.status !== 'done') return `Import failed: ${job.error}`;
  const errors = (job.errors ?? []).map(e => `${e.name}: ${e.error}`).join(' · ');
  if (!(job.playlist_total > 1)) {
    const failed = job.failed?.length ?? 0;
    return `Import finished${failed ? `: ${plural(failed, 'track')} failed` : ''}${errors ? `. ${errors}` : ''}`;
  }
  const playlists = job.playlist_ids?.length ?? job.playlist_total - (job.errors?.length ?? 0);
  const failedSongs = job.songs_failed_all ?? 0;
  // `songs_done_all` counts processed songs, failed ones included.
  const songs = Math.max(0, (job.songs_done_all ?? 0) - failedSongs);
  return `Imported ${plural(playlists, 'playlist')} (${plural(songs, 'song')}).`
    + (failedSongs ? ` ${failedSongs} failed.` : '')
    + (errors ? ` ${errors}` : '');
};
