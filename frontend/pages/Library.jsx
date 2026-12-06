import { use } from 'react';
import { iconUrl } from '../utils/api';
import { AppContext } from '../utils/context';
import { progressText } from '../utils/importList';
import { primaryButton, titleStyle } from '../utils/styles';
import Cover from '../components/Cover';

const Library = ({ playlists, openPlaylist, importJob }) => {
  const { openImport } = use(AppContext);

  return (
    <div style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
        <h2 style={titleStyle}>Your Library</h2>
        <button onClick={() => openImport()} style={{ ...primaryButton, marginBottom: '16px' }}>Import playlist</button>
      </div>
      {importJob?.status === 'running' && (
        <p role="status" style={{ color: '#b3b3b3', marginBottom: '16px' }}>
          {progressText(importJob)}
        </p>
      )}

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
