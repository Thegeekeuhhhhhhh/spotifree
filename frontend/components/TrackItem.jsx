import { use, useState } from 'react';
import { Play, Pause, Heart, Ellipsis } from 'lucide-react';
import { formatTime } from '../utils/helpers';
import { AppContext } from '../utils/context';
import { iconButton } from '../utils/styles';
import CircularLoader from '../utils/CircularLoader';
import Cover from './Cover';
import { Popover, MenuItem } from './Popover';

// `list` is the queue this track belongs to; `playlistId` is set when shown inside a playlist page.
const TrackItem = ({ track, list, playlistId }) => {
  const { currentTrack, isPlaying, likedTracks, playlists, playFrom, toggleLike, addToPlaylist, removeFromPlaylist, notify, setDragging } = use(AppContext);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadingError, setDownloadingError] = useState(false);
  const isCurrent = track.id === currentTrack?.id;
  const isLiked = likedTracks.includes(track.id);

  // Wraps actions that may download the track first: spinner while running, red title + snackbar on failure.
  const run = async (action) => {
    setDownloadingError(false);
    setIsDownloading(track.id < 0);
    try {
      await action();
    } catch (e) {
      setDownloadingError(track.id < 0);
      notify(e.message);
    } finally {
      setIsDownloading(false);
    }
  };

  const play = () => run(() => playFrom(track, list));

  return (
    <div
      draggable
      tabIndex={0}
      onDragStart={(e) => {
        setDragging(true);
        e.dataTransfer.setData('text/plain', JSON.stringify(track));
        e.target.style.opacity = 0.5;
      }}
      onDragEnd={(e) => {
        setDragging(false);
        e.target.style.opacity = 1;
      }}
      onClick={play}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) play(); }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        padding: '12px',
        borderRadius: '8px',
        cursor: 'move',
        backgroundColor: isCurrent ? '#282828' : 'transparent',
        transition: 'background-color 0.2s'
      }}
      onMouseEnter={(e) => {
        if (!isCurrent) e.currentTarget.style.backgroundColor = '#282828';
      }}
      onMouseLeave={(e) => {
        if (!isCurrent) e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      <Cover image={track.miniature}>
        {isDownloading ? <CircularLoader size={80} color={'#8d67ab'} /> : isCurrent && isPlaying ? <Pause size={20} /> : <Play size={20} />}
      </Cover>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: !downloadingError ? "white" : "red" }}>{track.title}</div>
        <div style={{ fontSize: '14px', color: '#b3b3b3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.author}</div>
      </div>
      <button
        aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
        aria-pressed={isLiked}
        onClick={(e) => {
          e.stopPropagation();
          run(() => toggleLike(track));
        }}
        style={iconButton}
      >
        <Heart
          size={20}
          style={{ color: isLiked ? '#1db954' : '#b3b3b3' }}
          fill={isLiked ? '#1db954' : 'none'}
        />
      </button>
      <Popover
        label={`More options for ${track.title}`}
        trigger={<Ellipsis size={24} style={{ color: '#b3b3b3' }} />}
        triggerStyle={iconButton}
      >
        {(close) => {
          const targets = playlists.filter(p => !p.tracks.includes(track.id));
          return (
            <>
              <div style={{ padding: '8px 12px 4px', fontSize: '12px', fontWeight: '600', color: '#b3b3b3', letterSpacing: '0.1em' }}>ADD TO PLAYLIST</div>
              {targets.length === 0 && <MenuItem disabled>No other playlist</MenuItem>}
              {targets.map(p => (
                <MenuItem key={p.id} onClick={() => { close(); run(() => addToPlaylist(track, p.id)); }}>{p.name}</MenuItem>
              ))}
              {playlistId !== undefined && (
                <>
                  <div style={{ borderTop: '1px solid #3e3e3e', margin: '4px 0' }} />
                  <MenuItem onClick={() => { close(); run(() => removeFromPlaylist(track, playlistId)); }}>Remove from this playlist</MenuItem>
                </>
              )}
            </>
          );
        }}
      </Popover>
      <div style={{ fontSize: '14px', color: '#b3b3b3', width: '48px', textAlign: 'right' }}>{formatTime(track.length)}</div>
    </div>
  );
};

export default TrackItem;
