import { use } from "react";
import { formatTime } from "../utils/helpers";
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Heart, Shuffle, Repeat, ListMusic } from 'lucide-react';
import { AppContext } from "../utils/context";
import { iconButton } from "../utils/styles";
import Cover from "./Cover";

const repeatLabels = ['Repeat: off', 'Repeat: all', 'Repeat: one'];

const Player = ({ progress, duration, onSeek, volume, setVolume, isMuted, setIsMuted, repeatMode, setRepeatMode, isShuffle, setIsShuffle, queueOpen, onToggleQueue, onPrevious, onNext, onTogglePlay }) => {
  const { currentTrack, isPlaying, likedTracks, toggleLike, notify } = use(AppContext);
  const isLiked = likedTracks.includes(currentTrack?.id);
  const muted = isMuted || volume === 0;

  return (
    <>
    <div style={{ backgroundColor: '#181818', borderTop: '1px solid #282828', padding: '16px', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1, minWidth: 0 }}>
            <Cover image={currentTrack?.miniature} />
            <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentTrack?.title}</div>
            <div style={{ fontSize: '14px', color: '#b3b3b3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentTrack?.author}</div>
            </div>
        </div>

        <button
          aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
          aria-pressed={isLiked}
          disabled={!currentTrack}
          onClick={() => toggleLike(currentTrack).catch(e => notify(e.message))}
          style={iconButton}
        >
          <Heart
            size={24}
            style={{ color: isLiked ? '#1db954' : '#b3b3b3' }}
            fill={isLiked ? '#1db954' : 'none'}
          />
        </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
            <button
            aria-label="Shuffle"
            aria-pressed={isShuffle}
            onClick={() => setIsShuffle(!isShuffle)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: isShuffle ? '#1db954' : '#b3b3b3', padding: 0 }}
            >
            <Shuffle size={20} />
            </button>

            <button aria-label="Previous" onClick={onPrevious} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b3b3b3', padding: 0 }}>
            <SkipBack size={24} />
            </button>

            <button
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={onTogglePlay}
            style={{
                width: '50px',
                height: '50px',
                backgroundColor: '#fff',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                cursor: 'pointer',
                transition: 'transform 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.1)'}
            onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
            >
            {isPlaying ? <Pause size={24} style={{ color: '#000' }} /> : <Play size={24} style={{ color: '#000', marginLeft: '2px' }} />}
            </button>

            <button aria-label="Next" onClick={onNext} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b3b3b3', padding: 0 }}>
            <SkipForward size={24} />
            </button>

            <button
            aria-label={repeatLabels[repeatMode]}
            onClick={() => setRepeatMode((repeatMode + 1) % 3)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: repeatMode > 0 ? '#1db954' : '#b3b3b3', padding: 0, position: 'relative' }}
            >
            <Repeat size={20} />
            {repeatMode === 2 && (
                <span style={{ position: 'absolute', top: '-4px', right: '-4px', fontSize: '10px' }}>1</span>
            )}
            </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%' }}>
            <span style={{ fontSize: '12px', color: '#b3b3b3', width: '40px', textAlign: 'right' }}>{formatTime(progress)}</span>
            <input
            type="range"
            aria-label="Seek"
            min="0"
            max={duration || 0}
            step="any"
            value={progress}
            onChange={(e) => onSeek(Number(e.target.value))}
            style={{
                flex: 1,
                height: '4px',
                backgroundColor: '#4d4d4d',
                borderRadius: '4px',
                outline: 'none',
                cursor: 'pointer',
                appearance: 'none',
                WebkitAppearance: 'none'
            }}
            />
            <span style={{ fontSize: '12px', color: '#b3b3b3', width: '40px' }}>{formatTime(duration)}</span>
        </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
        <button
          aria-label="Queue"
          aria-pressed={queueOpen}
          onClick={onToggleQueue}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: queueOpen ? '#1db954' : '#b3b3b3', padding: 0, marginRight: '8px' }}
        >
            <ListMusic size={20} />
        </button>
        <button aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => setIsMuted(!isMuted)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b3b3b3', padding: 0 }}>
            {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
        <input
            type="range"
            aria-label="Volume"
            min="0"
            max="100"
            value={isMuted ? 0 : volume}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              setIsMuted(false);
            }}
            style={{
            width: '96px',
            height: '4px',
            backgroundColor: '#4d4d4d',
            borderRadius: '4px',
            outline: 'none',
            cursor: 'pointer',
            appearance: 'none',
            WebkitAppearance: 'none'
            }}
        />
        </div>
    </div>

    <style>{`
        input[type="range"]::-webkit-slider-thumb {
        appearance: none;
        width: 12px;
        height: 12px;
        background: #fff;
        border-radius: 50%;
        cursor: pointer;
        }
        input[type="range"]::-moz-range-thumb {
        width: 12px;
        height: 12px;
        background: #fff;
        border-radius: 50%;
        cursor: pointer;
        border: none;
        }
        input[type="range"]:focus-visible {
        outline: 2px solid #fff !important;
        outline-offset: 4px;
        }
    `}</style>
    </>
  );
};

export default Player;
