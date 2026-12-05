import { use, useRef, useState } from 'react';
import { api, iconUrl } from '../utils/api';
import { AppContext } from '../utils/context';
import { inputStyle, primaryButton, secondaryButton, titleStyle } from '../utils/styles';
import Cover from '../components/Cover';
import Modal from '../components/Modal';

const ImportModal = ({ onClose, onStarted }) => {
  const { notify } = use(AppContext);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const start = async (request) => {
    setBusy(true);
    try {
      onStarted((await request()).job_id);
      onClose();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Import playlist" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (url.trim()) start(() => api('/import', { method: 'POST', body: { url: url.trim() } }));
      }}>
        <label htmlFor="import-url" style={{ display: 'block', fontSize: '14px', color: '#b3b3b3', marginBottom: '8px' }}>
          YouTube, Spotify or Deezer playlist link
        </label>
        <input
          id="import-url"
          type="url"
          autoFocus
          placeholder="https://..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={inputStyle}
        />
        <input
          ref={fileRef}
          type="file"
          accept=".json,.m3u,.m3u8"
          hidden
          onChange={async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) {
              const content = await file.text();
              start(() => api('/import/file', { method: 'POST', body: { filename: file.name, content } }));
            }
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <button type="button" onClick={onClose} style={secondaryButton}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => fileRef.current.click()} style={secondaryButton}>Import from file</button>
          <button type="submit" disabled={busy} style={primaryButton}>Import</button>
        </div>
      </form>
    </Modal>
  );
};

const Library = ({ playlists, openPlaylist, importJob, onImportStarted }) => {
  const [importing, setImporting] = useState(false);

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
        <h2 style={titleStyle}>Your Library</h2>
        <button onClick={() => setImporting(true)} style={{ ...primaryButton, marginBottom: '16px' }}>Import playlist</button>
      </div>
      {importJob?.status === 'running' && (
        <p role="status" style={{ color: '#b3b3b3', marginBottom: '16px' }}>
          Importing {importJob.done}/{importJob.total || '?'}…{importJob.failed?.length ? ` (${importJob.failed.length} failed)` : ''}
        </p>
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} onStarted={onImportStarted} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {playlists.map(playlist => (
          <button
            key={playlist.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              padding: '12px',
              borderRadius: '8px',
              cursor: 'pointer',
              backgroundColor: 'transparent',
              transition: 'background-color 0.2s',
              border: 'none',
              color: 'inherit',
              textAlign: 'left',
              fontWeight: '400',
              lineHeight: 'inherit'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#282828'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            onClick={() => openPlaylist(playlist.id)}
          >
            <Cover image={iconUrl(playlist)} size={56} />
            <div>
              <div style={{ fontWeight: '600', fontSize: '16px' }}>{playlist.name}</div>
              <div style={{ fontSize: '14px', color: '#b3b3b3' }}>Playlist • {playlist.tracks?.length} song{playlist.tracks?.length == 1 ? '' : 's'}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default Library;
