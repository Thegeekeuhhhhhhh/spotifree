import { useState, useRef, useEffect, useEffectEvent } from 'react';
import { Search } from 'lucide-react';
import Snackbar from '@mui/material/Snackbar';
import Sidebar from './components/Sidebar';
import TrackItem from './components/TrackItem';
import Player from './components/Player';
import Modal from './components/Modal';
import ImportModal from './components/ImportModal';
import Library from './pages/Library';
import PlaylistPage from './pages/PlaylistPage';
import Settings from './pages/Settings';
import Downloads from './pages/Downloads';
import QueuePanel from './components/QueuePanel';
import { Route } from './utils/Router';
import CircularLoader from './utils/CircularLoader';
import { api, config, mediaUrl } from './utils/api';
import { AppContext } from './utils/context';
import * as Q from './utils/queue';
import { SERVICE_NAMES, summaryText } from './utils/importList';
import { inputStyle, primaryButton, secondaryButton } from './utils/styles';

const videoId = (track) => track.video_id || track.url?.match(/[?&]v=([^&]+)/)?.[1];
const QUEUE_KEY = 'spotifree.queue.v1';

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
  const [importModal, setImportModal] = useState(null); // {tab} while the Import window is open; tab undefined = default
  const [connectedService, setConnectedService] = useState(null); // shows the "<Service> connected" pop-up
  const connectRun = useRef(0); // bumped by each Connect so an older poll stops

  // Playback
  const audioRef = useRef(null);
  const historyRef = useRef([]); // previously played tracks, popped by "Previous"
  const retriedRef = useRef(null); // track id whose missing audio was re-downloaded once after a playback error
  // Restored paused, at the start of the current track.
  const [queue, setQueue] = useState(() => Q.restore(localStorage.getItem(QUEUE_KEY)));
  const [queueOpen, setQueueOpen] = useState(false);
  const currentTrack = queue.current;
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(() => queue.current?.length || 0);
  const [volume, setVolume] = useState(10);
  const [isMuted, setIsMuted] = useState(false);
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

  // Swap a track for its downloaded copy everywhere it is shown (search results have a negative id until stored).
  const replaceTrack = (old, track) => {
    const swap = list => list.map(t => (t.id === old.id ? track : t));
    setResults(swap);
    setTracks(swap);
    setSelectedPlaylist(p => p && { ...p, tracks: swap(p.tracks ?? []) });
    setQueue(q => Q.replaceTrack(q, old.id, track));
  };

  // Downloads the track first if needed: new search results, or stored tracks whose audio was freed.
  const resolve = async (track) => {
    let stored = track;
    if (track.id < 0) stored = await api(`/fetch/video/${videoId(track)}`);
    else if (track.downloaded === false) stored = await api(`/tracks/${track.id}/ensure`, { method: 'POST' });
    if (stored !== track) replaceTrack(track, stored);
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

  // Applies `step` (a pure queue function) and plays the resulting current track.
  // `step` is re-applied to the latest queue after the download, so queue edits made meanwhile are kept.
  const playStep = async (step, fromHistory = false) => {
    const target = step(queue).current;
    if (!target) return;
    const t = await resolve(target);
    setQueue(q => Q.replaceTrack(step(q), target.id, t));
    const audio = audioRef.current;
    if (t.id === currentTrack?.id) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      setIsPlaying(true);
      return;
    }
    if (currentTrack && !fromHistory) historyRef.current.push(currentTrack);
    setProgress(0);
    setDuration(t.length || 0);
    setIsPlaying(true);
    api(`/tracks/${t.id}/played`, { method: 'POST' }).catch(() => {});
  };

  // Playing from a list makes that list the queue context ("Next up from <listName>").
  const playFrom = async (track, list, listName) => {
    if (track.id === currentTrack?.id) {
      setIsPlaying(!isPlaying);
      return;
    }
    await playStep(q => Q.playContext(q, list, list.findIndex(t => t.id === track.id), listName));
  };

  const handleNext = () => playStep(Q.next).catch(e => notify(e.message));

  const handlePrevious = () => {
    const audio = audioRef.current;
    if (audio.currentTime > 5) {
      audio.currentTime = 0;
      return;
    }
    const previous = historyRef.current.pop();
    playStep(previous ? q => Q.jumpTo(q, previous) : Q.prev, true).catch(e => notify(e.message));
  };

  // The audio file may have been freed by the storage limit since the list was loaded: download it again once.
  const handleAudioError = async () => {
    const t = currentTrack;
    // Paused (e.g. queue restored at startup): don't re-download a freed song until the user presses play.
    if (!t || !isPlaying) return;
    if (t.id > 0 && retriedRef.current !== t.id) {
      retriedRef.current = t.id;
      try {
        replaceTrack(t, await api(`/tracks/${t.id}/ensure`, { method: 'POST' }));
        audioRef.current.load();
        return;
      } catch {
        // fall through to the error message
      }
    }
    setIsPlaying(false);
    notify(`Cannot play "${t.title}"`);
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
    // A source that failed while paused has no new error event: retry through the error handler on play.
    if (isPlaying && currentTrack) audio.play().catch(() => { if (audio.error) audio.dispatchEvent(new Event('error')); });
    else audio.pause();
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  }, [queue]);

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
      notify(summaryText(job));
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

  const openImport = (tab) => {
    setConnectedService(null);
    setImportModal({ tab });
  };

  // Starts OAuth in the browser and polls until the account is linked (2 min max).
  // Resolves with the new /settings payload, or null on failure/timeout (already reported).
  const connect = async (key, showModal = true) => {
    const run = ++connectRun.current;
    try {
      const wasConnected = Boolean((await api('/settings')).connected?.[key]);
      config.openExternal((await api(`/oauth/${key}/start`)).url);
      for (let tick = 0; tick < 60; tick++) {
        await new Promise(r => setTimeout(r, 2000));
        if (connectRun.current !== run) return null;
        const data = await api('/settings');
        if (!data.connected?.[key]) continue;
        // Reconnect (Spotify Liked Songs scope): already connected, so wait for the new scope instead.
        if (wasConnected && data.needs_reconnect?.[key]) continue;
        notify(`${SERVICE_NAMES[key]} connected. You can now import your playlists.`);
        if (showModal) setConnectedService(key);
        return data;
      }
      notify('Connection timed out');
    } catch (e) {
      if (connectRun.current === run) notify(e.message);
    }
    return null;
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

  const reorderPlaylist = async (ids) => {
    const before = selectedPlaylist;
    const byId = new Map(before.tracks.map(t => [t.id, t]));
    setSelectedPlaylist({ ...before, tracks: ids.map(id => byId.get(id)) });
    try {
      await api('/playlist/reorder', { method: 'POST', body: { playlist_id: before.id, tracks: ids } });
    } catch (e) {
      setSelectedPlaylist(before);
      notify(e.message);
    }
  };

  const playNext = (track) => {
    setQueue(q => Q.playNext(q, track));
    notify(`"${track.title}" plays next`);
  };
  const addToQueue = (track) => {
    setQueue(q => Q.addToQueue(q, track));
    notify(`Added "${track.title}" to the queue`);
  };

  const context = { currentTrack, isPlaying, likedTracks, playlists, playFrom, playNext, addToQueue, toggleLike, addToPlaylist, removeFromPlaylist, notify, setDragging, openImport, connect };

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
      {importModal && (
        <ImportModal initialTab={importModal.tab} onClose={() => setImportModal(null)} onStarted={startImport} />
      )}
      {connectedService && (
        <Modal title={`${SERVICE_NAMES[connectedService]} connected`} onClose={() => setConnectedService(null)}>
          <p style={{ color: '#b3b3b3', marginBottom: '16px' }}>
            You can now import your {SERVICE_NAMES[connectedService]} playlists into Spotifree.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
            <button type="button" onClick={() => setConnectedService(null)} style={secondaryButton}>Later</button>
            <button type="button" autoFocus onClick={() => openImport(connectedService)} style={primaryButton}>Browse my playlists</button>
          </div>
        </Modal>
      )}
      <audio
        ref={audioRef}
        src={currentTrack ? mediaUrl('/audio/' + currentTrack.name) : undefined}
        onTimeUpdate={(e) => setProgress(Math.floor(e.currentTarget.currentTime))}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={handleEnded}
        onError={handleAudioError}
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
          <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          <main style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
            <Route path="/" currentPath={currentPath}>
              <>
                <div style={{ padding: '24px' }}>
                  <h2 style={{ fontSize: '32px', fontWeight: 'bold', marginBottom: '8px' }}>Playing Now</h2>
                  <p style={{ color: '#b3b3b3' }}>All your tracks</p>
                </div>
                <div style={{ flex: 1, overflowY: 'auto', padding: '0 24px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {tracks.map(track => <TrackItem key={track.id} track={track} list={tracks} listName="Home" />)}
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
                      {results.map(track => <TrackItem key={track.id} track={track} list={results} listName="Search" />)}
                    </div>
                  </div>
                )}
              </div>
            </Route>
            <Route path="/library" currentPath={currentPath}>
              <Library playlists={playlists} openPlaylist={openPlaylist} importJob={importJob} />
            </Route>
            <Route path="/playlist" currentPath={currentPath}>
              {selectedPlaylist && (
                <PlaylistPage
                  playlist={selectedPlaylist}
                  onChanged={() => refresh().catch(e => notify(e.message))}
                  onReorder={reorderPlaylist}
                  onDeleted={() => {
                    setCurrentPath('/library');
                    setSelectedPlaylist(null);
                    loadPlaylists().catch(e => notify(e.message));
                  }}
                />
              )}
            </Route>
            <Route path="/downloads" currentPath={currentPath}>
              <Downloads />
            </Route>
            <Route path="/settings" currentPath={currentPath}>
              <Settings />
            </Route>
          </main>
          {queueOpen && (
            <QueuePanel
              queue={queue}
              onJump={(list, index) => playStep(q => Q.jump(q, list, index)).catch(e => notify(e.message))}
              onRemove={(list, index) => setQueue(q => Q.remove(q, list, index))}
              onMove={(from, to) => setQueue(q => Q.move(q, from, to))}
              onClear={() => setQueue(Q.clearManual)}
            />
          )}
          </div>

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
            isShuffle={queue.shuffle}
            setIsShuffle={(on) => setQueue(q => Q.setShuffle(q, on))}
            queueOpen={queueOpen}
            onToggleQueue={() => setQueueOpen(!queueOpen)}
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
