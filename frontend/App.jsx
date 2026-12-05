import { useState, useRef, useEffect, useEffectEvent } from 'react';
import { Search } from 'lucide-react';
import Snackbar from '@mui/material/Snackbar';
import Sidebar from './components/Sidebar';
import TrackItem from './components/TrackItem';
import Player from './components/Player';
import Modal from './components/Modal';
import Library from './pages/Library';
import PlaylistPage from './pages/PlaylistPage';
import Settings from './pages/Settings';
import { Route } from './utils/Router';
import CircularLoader from './utils/CircularLoader';
import { api, mediaUrl } from './utils/api';
import { AppContext } from './utils/context';
import { nextIndex, prevIndex } from './utils/queue';
import { inputStyle, primaryButton, secondaryButton } from './utils/styles';

const videoId = (track) => track.video_id || track.url?.match(/[?&]v=([^&]+)/)?.[1];

function App() {
  const [currentPath, setCurrentPath] = useState('/');
  const [tracks, setTracks] = useState([]);
  const [results, setResults] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [playlists, setPlaylists] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const [playlistCreationPopUp, setPlaylistCreationPopUp] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [importJobId, setImportJobId] = useState(null);
  const [importJob, setImportJob] = useState(null);

  // Playback
  const audioRef = useRef(null);
  const historyRef = useRef([]); // previously played tracks, popped by "Previous"
  const [trackList, setTrackList] = useState([]); // current queue
  const [currentTrack, setCurrentTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(10);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState(0); // 0 off (wraps around), 1 repeat all, 2 repeat one

  const likedTracks = playlists.find(p => p.id === 0)?.tracks ?? [];
  const notify = (msg) => setMessage(String(msg));

  const loadTracks = async () => setTracks(await api('/tracks'));
  const loadPlaylists = async () => setPlaylists(await api('/playlist/list'));
  // Reload the sidebar/library and, if shown, the open playlist.
  const refresh = async () => {
    await loadPlaylists();
    if (currentPath === '/playlist' && selectedPlaylist) {
      setSelectedPlaylist(await api(`/playlist/get/${selectedPlaylist.id}`));
    }
  };

  useEffect(() => {
    api('/tracks').then(setTracks).catch(e => setMessage(e.message));
    api('/playlist/list').then(setPlaylists).catch(e => setMessage(e.message));
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) return;
    let stale = false; // ignore responses of older queries
    const timer = setTimeout(() => {
      setIsSearching(true);
      api(`/search?q=${encodeURIComponent(q)}`)
        .then(r => { if (!stale) setResults(r); })
        .catch(e => { if (!stale) setMessage(e.message); })
        .finally(() => { if (!stale) setIsSearching(false); });
    }, 500);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const navigate = (path) => {
    setCurrentPath(path);
    if (path === '/') loadTracks().catch(e => notify(e.message));
  };

  const openPlaylist = async (id) => {
    setCurrentPath('/playlist');
    setSelectedPlaylist(null);
    try {
      setSelectedPlaylist(await api(`/playlist/get/${id}`));
    } catch (e) {
      notify(e.message);
    }
  };

  // Search results that are not downloaded yet have a negative id; swap them for the stored track.
  const replaceTrack = (old, track) => {
    const swap = list => list.map(t => (t.id === old.id ? track : t));
    setResults(swap);
    setTrackList(swap);
  };

  const resolve = async (track) => {
    if (track.id > 0) return track;
    const stored = await api(`/fetch/video/${videoId(track)}`);
    replaceTrack(track, stored);
    return stored;
  };

  const addToPlaylist = async (track, playlistId) => {
    if (track.id < 0) {
      replaceTrack(track, await api(`/fetch_dl/video/${videoId(track)}`, { method: 'POST', body: { playlist_id: playlistId } }));
    } else {
      await api('/playlist/update', { method: 'POST', body: { track: track.id, playlist_id: playlistId } });
    }
    await refresh();
  };

  const removeFromPlaylist = async (track, playlistId) => {
    await api('/playlist/delete', { method: 'DELETE', body: { track: track.id, playlist_id: playlistId } });
    await refresh();
  };

  const toggleLike = (track) => (likedTracks.includes(track.id) ? removeFromPlaylist(track, 0) : addToPlaylist(track, 0));

  const startTrack = async (track, fromHistory = false) => {
    const t = await resolve(track);
    const audio = audioRef.current;
    if (t.id === currentTrack?.id) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      setIsPlaying(true);
      return;
    }
    if (currentTrack && !fromHistory) historyRef.current.push(currentTrack);
    setCurrentTrack(t);
    setProgress(0);
    setDuration(t.length || 0);
    setIsPlaying(true);
  };

  const playFrom = async (track, list) => {
    if (track.id === currentTrack?.id) {
      setIsPlaying(!isPlaying);
      return;
    }
    setTrackList(list);
    await startTrack(track);
  };

  const handleNext = () => {
    const i = trackList.findIndex(t => t.id === currentTrack?.id);
    const j = nextIndex(trackList.length, i, isShuffle);
    if (j >= 0) startTrack(trackList[j]).catch(e => notify(e.message));
  };

  const handlePrevious = () => {
    const audio = audioRef.current;
    if (audio.currentTime > 5) {
      audio.currentTime = 0;
      return;
    }
    const previous = historyRef.current.pop();
    if (previous) {
      startTrack(previous, true).catch(e => notify(e.message));
      return;
    }
    const j = prevIndex(trackList.length, trackList.findIndex(t => t.id === currentTrack?.id));
    if (j >= 0) startTrack(trackList[j], true).catch(e => notify(e.message));
  };

  const handleEnded = () => {
    if (repeatMode === 2) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
    } else {
      handleNext();
    }
  };

  const seek = (seconds) => {
    audioRef.current.currentTime = seconds;
    setProgress(seconds);
  };

  const togglePlay = () => {
    if (currentTrack) setIsPlaying(!isPlaying);
  };

  // The <audio> element is the source of truth for progress; state only mirrors play/pause and volume into it.
  useEffect(() => {
    const audio = audioRef.current;
    if (isPlaying && currentTrack) audio.play().catch(() => {});
    else audio.pause();
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    audioRef.current.volume = volume / 100;
    audioRef.current.muted = isMuted;
  }, [volume, isMuted]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.author,
      artwork: currentTrack.miniature ? [{ src: currentTrack.miniature }] : [],
    });
  }, [currentTrack]);

  useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [isPlaying]);

  const onMediaAction = useEffectEvent((action, details) => {
    if (action === 'play') setIsPlaying(Boolean(currentTrack));
    else if (action === 'pause') setIsPlaying(false);
    else if (action === 'toggle') togglePlay();
    else if (action === 'previoustrack') handlePrevious();
    else if (action === 'nexttrack') handleNext();
    else if (action === 'seekto') seek(details.seekTime);
  });

  // Media keys + Space to play/pause.
  useEffect(() => {
    const actions = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'];
    const setHandlers = (make) => {
      if (!('mediaSession' in navigator)) return;
      for (const a of actions) {
        try {
          navigator.mediaSession.setActionHandler(a, make(a));
        } catch {
          // action not supported by this browser
        }
      }
    };
    setHandlers(a => details => onMediaAction(a, details));
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat) return;
      const t = e.target;
      // Leave Space to focused controls so buttons/rows stay keyboard-operable.
      if (t.isContentEditable || t.closest?.('input, textarea, select, button, a, [role="button"], [tabindex]')) return;
      e.preventDefault();
      onMediaAction('toggle');
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setHandlers(() => null);
    };
  }, []);

  const onImportTick = useEffectEvent(async () => {
    try {
      const job = await api(`/import/${importJobId}`);
      setImportJob(job);
      if (job.status === 'running') return;
      setImportJobId(null);
      await refresh();
      notify(job.status === 'done'
        ? `Import finished${job.failed?.length ? `: ${job.failed.length} track${job.failed.length > 1 ? 's' : ''} failed` : ''}`
        : `Import failed: ${job.error}`);
    } catch (e) {
      setImportJobId(null);
      notify(e.message);
    }
  });

  useEffect(() => {
    if (importJobId === null) return;
    const timer = setInterval(onImportTick, 1500);
    return () => clearInterval(timer);
  }, [importJobId]);

  const startImport = (jobId) => {
    setImportJob({ status: 'running', done: 0, total: 0, failed: [] });
    setImportJobId(jobId);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (playlistName.trim() === '') return;
    setPlaylistName('');
    setPlaylistCreationPopUp(false);
    try {
      await api('/playlist/create', { method: 'POST', body: { name: playlistName } });
      await loadPlaylists();
    } catch (err) {
      notify(err.message);
    }
  };

  const context = { currentTrack, isPlaying, likedTracks, playlists, playFrom, toggleLike, addToPlaylist, removeFromPlaylist, notify, setDragging };

  return (
    <AppContext value={context}>
      {playlistCreationPopUp && (
        <Modal title="Create New Playlist" onClose={() => setPlaylistCreationPopUp(false)}>
          <form onSubmit={handleSubmit}>
            <input
              type="text"
              aria-label="Playlist Name"
              placeholder="Playlist Name"
              autoFocus
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              style={inputStyle}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button type="button" onClick={() => setPlaylistCreationPopUp(false)} style={secondaryButton}>
                Cancel
              </button>
              <button type="submit" style={primaryButton}>
                Create Playlist
              </button>
            </div>
          </form>
        </Modal>
      )}
      <audio
        ref={audioRef}
        src={currentTrack ? mediaUrl('/audio/' + currentTrack.name) : undefined}
        onTimeUpdate={(e) => setProgress(Math.floor(e.currentTarget.currentTime))}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={handleEnded}
        onError={() => {
          if (!currentTrack) return;
          setIsPlaying(false);
          notify(`Cannot play "${currentTrack.title}"`);
        }}
      />
      <div style={{ display: 'flex', height: '100vh', backgroundColor: '#000', color: '#fff', fontFamily: 'system-ui, -apple-system, sans-serif', width: "100vw", overflow: "hidden" }}>
        <Sidebar
          currentPath={currentPath}
          navigate={navigate}
          playlists={playlists}
          dragging={dragging}
          onNewPlaylist={() => setPlaylistCreationPopUp(true)}
          openPlaylist={openPlaylist}
          onDropTrack={(track, playlistId) => addToPlaylist(track, playlistId).catch(e => notify(e.message))}
        />

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'linear-gradient(180deg, #5b247a 0%, #000 100%)', width: "100%", overflow: 'hidden' }}>
          <main style={{ flex: 1, overflowY: 'auto' }}>
            <Route path="/" currentPath={currentPath}>
              <>
                <div style={{ padding: '24px' }}>
                  <h2 style={{ fontSize: '32px', fontWeight: 'bold', marginBottom: '8px' }}>Playing Now</h2>
                  <p style={{ color: '#b3b3b3' }}>All your tracks</p>
                </div>
                <div style={{ flex: 1, overflowY: 'auto', padding: '0 24px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {tracks.map(track => <TrackItem key={track.id} track={track} list={tracks} />)}
                  </div>
                </div>
              </>
            </Route>
            <Route path="/search" currentPath={currentPath}>
              <div style={{ padding: '24px' }}>
                <h2 style={{ fontSize: '32px', fontWeight: 'bold', marginBottom: '16px' }}>Search</h2>

                <div style={{ position: 'relative', marginBottom: '32px' }}>
                  <Search size={20} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: '#b3b3b3' }} />
                  <input
                    type="text"
                    aria-label="Search"
                    placeholder="What do you want to listen to ?"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                      width: '90%',
                      right: "16px",
                      padding: '12px 0px 12px 40px',
                      backgroundColor: '#fff',
                      color: '#000',
                      border: 'none',
                      borderRadius: '24px',
                      fontSize: '14px',
                      outline: 'none'
                    }}
                  />
                </div>

                {searchQuery.trim() !== '' && (
                  <div>
                    <h3 style={{ fontSize: '20px', fontWeight: 'bold', marginBottom: '16px' }}>
                      {isSearching ? <CircularLoader /> :
                      results.length > 0 ? `Found ${results.length} track${results.length > 1 ? 's' : ''}` : 'No results found'}
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {results.map(track => <TrackItem key={track.id} track={track} list={results} />)}
                    </div>
                  </div>
                )}
              </div>
            </Route>
            <Route path="/library" currentPath={currentPath}>
              <Library playlists={playlists} openPlaylist={openPlaylist} importJob={importJob} onImportStarted={startImport} />
            </Route>
            <Route path="/playlist" currentPath={currentPath}>
              {selectedPlaylist && (
                <PlaylistPage
                  playlist={selectedPlaylist}
                  onChanged={() => refresh().catch(e => notify(e.message))}
                  onDeleted={() => {
                    setCurrentPath('/library');
                    setSelectedPlaylist(null);
                    loadPlaylists().catch(e => notify(e.message));
                  }}
                />
              )}
            </Route>
            <Route path="/settings" currentPath={currentPath}>
              <Settings />
            </Route>
          </main>

          <Player
            progress={progress}
            duration={duration}
            onSeek={seek}
            volume={volume}
            setVolume={setVolume}
            isMuted={isMuted}
            setIsMuted={setIsMuted}
            repeatMode={repeatMode}
            setRepeatMode={setRepeatMode}
            isShuffle={isShuffle}
            setIsShuffle={setIsShuffle}
            onPrevious={handlePrevious}
            onNext={handleNext}
            onTogglePlay={togglePlay}
          />
          <Snackbar
            open={message !== ''}
            autoHideDuration={4000}
            onClose={() => setMessage('')}
            message={message}
          />
        </div>
      </div>
    </AppContext>
  );
}

export default App;
