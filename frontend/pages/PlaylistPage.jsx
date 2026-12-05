import { use, useRef, useState } from 'react';
import { api, config, download, iconUrl } from '../utils/api';
import { AppContext } from '../utils/context';
import { inputStyle, primaryButton, secondaryButton } from '../utils/styles';
import Cover from '../components/Cover';
import Modal from '../components/Modal';
import TrackItem from '../components/TrackItem';
import { Popover, MenuItem } from '../components/Popover';

const RenameModal = ({ playlist, onClose, onDone }) => {
  const { notify } = use(AppContext);
  const [name, setName] = useState(playlist.name);
  return (
    <Modal title="Rename Playlist" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        try {
          await api('/playlist/rename', { method: 'POST', body: { playlist_id: playlist.id, name: name.trim() } });
          onClose();
          onDone();
        } catch (err) {
          notify(err.message);
        }
      }}>
        <input
          type="text"
          aria-label="Playlist Name"
          placeholder="Playlist Name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={inputStyle}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <button type="button" onClick={onClose} style={secondaryButton}>Cancel</button>
          <button type="submit" style={primaryButton}>Rename</button>
        </div>
      </form>
    </Modal>
  );
};

const PlaylistPage = ({ playlist, onChanged, onDeleted, onReorder }) => {
  const { notify } = use(AppContext);
  const [modal, setModal] = useState(null); // 'rename' | 'delete' | null
  const fileRef = useRef(null);
  const dragFrom = useRef(null); // index of the row being dragged
  const [dropAt, setDropAt] = useState(null); // index the dragged row would be inserted before
  const ids = playlist.tracks?.map(t => t.id) ?? [];

  // `to` is an insertion index in the current list.
  const moveRow = (from, to) => {
    const order = ids.toSpliced(from, 1);
    order.splice(from < to ? to - 1 : to, 0, ids[from]);
    if (order.some((id, i) => id !== ids[i])) onReorder(order);
  };
  const isLiked = playlist.id === 0;
  const count = playlist.tracks?.length ?? 0;

  const act = async (fn) => {
    try {
      await fn();
    } catch (e) {
      notify(e.message);
    }
  };

  const uploadIcon = (file) => act(async () => {
    const formData = new FormData();
    formData.append('file', file);
    await api(`/playlist/${playlist.id}/icon`, { method: 'POST', formData });
    onChanged();
  });

  const exportYoutube = () => act(async () => {
    notify('Exporting to YouTube…');
    const res = await api(`/playlist/${playlist.id}/export/youtube`, { method: 'POST' });
    notify(`Exported to YouTube: ${res.added} added, ${res.skipped} skipped`);
    config.openExternal(res.url);
  });

  return (
    <>
      <div style={{ padding: '24px', display: 'flex', alignItems: 'flex-end', gap: '24px' }}>
        <button
          aria-label="Change playlist image"
          title="Change playlist image"
          onClick={() => fileRef.current.click()}
          style={{ padding: 0, border: 'none', background: 'none', borderRadius: '4px', cursor: 'pointer', flexShrink: 0 }}
        >
          <Cover image={iconUrl(playlist)} size={160} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) uploadIcon(file);
          }}
        />
        <div style={{ minWidth: 0 }}>
          <p style={{ fontSize: '14px', color: '#b3b3b3' }}>Playlist</p>
          <h2 style={{ fontSize: '32px', fontWeight: 'bold', marginBottom: '8px' }}>{playlist.name}</h2>
          <p style={{ color: '#b3b3b3', marginBottom: '16px' }}>{count} song{count === 1 ? '' : 's'}</p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button disabled={isLiked} onClick={() => setModal('rename')} style={{ ...secondaryButton, opacity: isLiked ? 0.5 : 1 }}>Rename</button>
            <button disabled={isLiked} onClick={() => setModal('delete')} style={{ ...secondaryButton, opacity: isLiked ? 0.5 : 1 }}>Delete</button>
            {playlist.icon && (
              <button onClick={() => act(async () => {
                await api(`/playlist/${playlist.id}/icon`, { method: 'DELETE' });
                onChanged();
              })} style={secondaryButton}>Remove image</button>
            )}
            <Popover label="Export" trigger="Export ▾" triggerStyle={primaryButton}>
              {(close) => (
                <>
                  {['json', 'm3u'].map(format => (
                    <MenuItem key={format} onClick={() => {
                      close();
                      act(() => download(`/playlist/${playlist.id}/export?format=${format}`, `${playlist.name}.${format}`));
                    }}>{format.toUpperCase()} file</MenuItem>
                  ))}
                  <MenuItem onClick={() => { close(); exportYoutube(); }}>YouTube playlist</MenuItem>
                </>
              )}
            </Popover>
          </div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 24px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {playlist.tracks?.map((track, i) => (
            // Whole-row drag reorders here; the same drag still adds to a sidebar playlist (TrackItem sets the payload).
            <div
              key={track.id}
              onDragStart={() => { dragFrom.current = i; }}
              onDragEnd={() => { dragFrom.current = null; setDropAt(null); }}
              onDragOver={(e) => {
                if (dragFrom.current === null) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setDropAt(e.clientY > r.top + r.height / 2 ? i + 1 : i);
              }}
              onDrop={(e) => {
                if (dragFrom.current === null || dropAt === null) return;
                e.preventDefault();
                moveRow(dragFrom.current, dropAt);
                setDropAt(null);
              }}
              style={{
                borderRadius: '8px',
                boxShadow: dropAt === i ? '0 -2px 0 #1db954' : dropAt === i + 1 && i === ids.length - 1 ? '0 2px 0 #1db954' : 'none',
              }}
            >
              <TrackItem
                track={track}
                list={playlist.tracks}
                listName={playlist.name}
                playlistId={playlist.id}
                onMoveUp={i > 0 ? () => moveRow(i, i - 1) : undefined}
                onMoveDown={i < ids.length - 1 ? () => moveRow(i, i + 2) : undefined}
              />
            </div>
          ))}
        </div>
      </div>

      {modal === 'rename' && <RenameModal playlist={playlist} onClose={() => setModal(null)} onDone={onChanged} />}
      {modal === 'delete' && (
        <Modal title="Delete Playlist" onClose={() => setModal(null)}>
          <p style={{ color: '#b3b3b3', marginBottom: '16px' }}>Delete “{playlist.name}”? This cannot be undone.</p>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" autoFocus onClick={() => setModal(null)} style={secondaryButton}>Cancel</button>
            <button type="button" onClick={() => act(async () => {
              await api(`/playlist/${playlist.id}`, { method: 'DELETE' });
              setModal(null);
              onDeleted();
            })} style={primaryButton}>Delete</button>
          </div>
        </Modal>
      )}
    </>
  );
};

export default PlaylistPage;
