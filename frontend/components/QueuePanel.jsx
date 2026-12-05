import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { upcoming } from '../utils/queue';
import { iconButton } from '../utils/styles';
import Cover from './Cover';

const sectionTitle = { fontSize: '16px', fontWeight: 'bold', marginBottom: '8px' };

const Row = ({ track, current, onClick, onRemove, ...drag }) => (
  <div
    {...drag}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={(e) => { if (onClick && e.key === 'Enter' && e.target === e.currentTarget) onClick(); }}
    style={{
      display: 'flex', alignItems: 'center', gap: '12px', padding: '8px', borderRadius: '8px',
      cursor: onClick ? 'pointer' : 'default', backgroundColor: 'transparent', transition: 'background-color 0.2s',
      ...drag.style,
    }}
    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#282828'; }}
    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
  >
    <Cover image={track.miniature} size={40} />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: current ? '#1db954' : '#fff' }}>{track.title}</div>
      <div style={{ fontSize: '14px', color: '#b3b3b3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.author}</div>
    </div>
    {onRemove && (
      <button
        aria-label={`Remove ${track.title} from queue`}
        onClick={(e) => { e.stopPropagation(); onRemove(); }}
        style={{ ...iconButton, color: '#b3b3b3', display: 'flex' }}
      >
        <X size={18} />
      </button>
    )}
  </div>
);

// Right-side queue: "Now playing", "Next in queue" (manual) and "Next up" (rest of the list playback started from).
// Rows can be dragged within and between the two lists.
const QueuePanel = ({ queue, onJump, onRemove, onMove, onClear }) => {
  const dragFrom = useRef(null); // { list, index }
  const [dropAt, setDropAt] = useState(null); // { list, index } insertion point

  const dropProps = (list, index, isLast) => ({
    draggable: true,
    onDragStart: (e) => {
      dragFrom.current = { list, index };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-spotifree-queue', '');
    },
    onDragEnd: () => { dragFrom.current = null; setDropAt(null); },
    onDragOver: (e) => {
      if (!dragFrom.current) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      setDropAt({ list, index: e.clientY > r.top + r.height / 2 ? index + 1 : index });
    },
    onDrop: (e) => {
      if (!dragFrom.current || !dropAt) return;
      e.preventDefault();
      onMove(dragFrom.current, dropAt);
      setDropAt(null);
    },
    style: {
      boxShadow: dropAt?.list === list && dropAt.index === index ? '0 -2px 0 #1db954'
        : dropAt?.list === list && dropAt.index === index + 1 && isLast ? '0 2px 0 #1db954' : 'none',
    },
  });

  // Drop target for an empty list.
  const emptyZone = (list, text) => (
    <div
      onDragOver={(e) => { if (dragFrom.current) { e.preventDefault(); setDropAt({ list, index: 0 }); } }}
      onDrop={(e) => { if (dragFrom.current) { e.preventDefault(); onMove(dragFrom.current, { list, index: 0 }); setDropAt(null); } }}
      style={{
        fontSize: '14px', color: '#b3b3b3', padding: '8px', borderRadius: '8px',
        border: `1px dashed ${dropAt?.list === list ? '#1db954' : 'transparent'}`,
      }}
    >
      {text}
    </div>
  );

  const section = (list, tracks) => tracks.map((track, i) => (
    <Row
      key={`${list}-${i}-${track.id}`}
      track={track}
      onClick={() => onJump(list, i)}
      onRemove={() => onRemove(list, i)}
      {...dropProps(list, i, i === tracks.length - 1)}
    />
  ));

  const next = upcoming(queue);

  return (
    <aside
      aria-label="Queue"
      style={{ width: '320px', flexShrink: 0, backgroundColor: '#121212', borderLeft: '1px solid #282828', overflowY: 'auto', padding: '16px' }}
    >
      <h2 style={{ fontSize: '20px', fontWeight: 'bold', marginBottom: '16px' }}>Queue</h2>

      <h3 style={sectionTitle}>Now playing</h3>
      <div style={{ marginBottom: '24px' }}>
        {queue.current
          ? <Row track={queue.current} current />
          : <div style={{ fontSize: '14px', color: '#b3b3b3', padding: '8px' }}>Nothing is playing</div>}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
        <h3 style={sectionTitle}>Next in queue</h3>
        {queue.manual.length > 0 && (
          <button onClick={onClear} style={{ ...iconButton, color: '#b3b3b3', fontSize: '14px', fontWeight: '600' }}>Clear queue</button>
        )}
      </div>
      <div style={{ marginBottom: '24px' }}>
        {queue.manual.length ? section('manual', queue.manual) : emptyZone('manual', 'Use ⋯ → Play next or Add to queue on any song.')}
      </div>

      <h3 style={sectionTitle}>
        Next up{queue.name && <span style={{ color: '#b3b3b3', fontWeight: '400' }}> from {queue.name}</span>}
      </h3>
      <div>
        {next.length ? section('next', next) : emptyZone('next', 'Nothing else in this list.')}
      </div>
    </aside>
  );
};

export default QueuePanel;
