import { Music, Search, Home, Library, Settings, HardDrive } from 'lucide-react';
import { iconUrl } from '../utils/api';
import Cover from './Cover';

const navItems = [
  { path: '/', label: 'Home', Icon: Home },
  { path: '/search', label: 'Search', Icon: Search },
  { path: '/library', label: 'Your Library', Icon: Library },
  { path: '/downloads', label: 'Downloads', Icon: HardDrive },
  { path: '/settings', label: 'Settings', Icon: Settings },
];

const PlaylistLabel = ({ playlist }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
    <Cover image={iconUrl(playlist)} size={32} />
    <div style={{ minWidth: 0 }}>
      <div style={{ fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{playlist.name}</div>
      <div style={{ fontSize: '12px' }}>{playlist.tracks?.length} song{playlist.tracks?.length == 1 ? '' : 's'}</div>
    </div>
  </div>
);

const Sidebar = ({ currentPath, navigate, playlists, dragging, onNewPlaylist, openPlaylist, onDropTrack }) => {
  return (
    <div style={{ width: "240px", backgroundColor: '#000', padding: '24px', display: 'flex', flexDirection: 'column', flexShrink: 0, overflowY: 'auto' }}>
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Music style={{ color: '#1db954' }} size={32} />
          Spotifree
        </h1>

        <nav aria-label="Main" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {navItems.map(({ path, label, Icon }) => (
            <button
              key={path}
              onClick={() => navigate(path)}
              aria-current={currentPath === path ? 'page' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                color: currentPath === path ? '#fff' : '#b3b3b3',
                textDecoration: 'none',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: '16px',
                fontWeight: currentPath === path ? '600' : '400',
                padding: '8px 0',
                textAlign: 'left'
              }}
            >
              <Icon size={24} />
              {label}
            </button>
          ))}
        </nav>
      </div>

      <div style={{ flex: 1 }}>
        <h2 style={{ fontSize: '12px', fontWeight: '600', color: '#b3b3b3', marginBottom: '12px', letterSpacing: '0.1em' }}>
          {"PLAYLISTS "}
          <button onClick={onNewPlaylist} aria-label="New playlist">
            NEW +
          </button>
        </h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {playlists.map(playlist => (
            dragging ? (
              <div
                key={playlist.id}
                onDrop={(e) => {
                  e.preventDefault();
                  onDropTrack(JSON.parse(e.dataTransfer.getData('text/plain')), playlist.id);
                }}
                onDragOver={(e) => e.preventDefault()}
                style={{ border: '1px dashed #ddd', color: '#b3b3b3', cursor: 'pointer' }}
              >
                <PlaylistLabel playlist={playlist} />
              </div>
            ) : (
              <button
                key={playlist.id}
                onClick={() => openPlaylist(playlist.id)}
                style={{ color: '#b3b3b3', cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontSize: '16px', fontWeight: '400', lineHeight: 'inherit', borderRadius: 0 }}
              >
                <PlaylistLabel playlist={playlist} />
              </button>
            )
          ))}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
