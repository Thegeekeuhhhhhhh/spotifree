import { use, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { api, config } from '../utils/api';
import { AppContext } from '../utils/context';
import { formatBytes, formatDate } from '../utils/helpers';
import { inputStyle, mutedText, primaryButton, secondaryButton, titleStyle } from '../utils/styles';
import Cover from '../components/Cover';
import Modal from '../components/Modal';

const GB = 1024 ** 3;
const limitOptions = [1, 2, 5, 10, 20, 50];
const labelStyle = { display: 'block', fontSize: '14px', color: '#b3b3b3', marginBottom: '8px' };
const headStyle = { fontSize: '12px', fontWeight: '600', color: '#b3b3b3', letterSpacing: '0.1em' };
const checkbox = { width: '16px', height: '16px', accentColor: '#1db954', cursor: 'pointer', flexShrink: 0 };
// Column widths after the title column.
const cols = { playlists: '80px', added: '110px', last_played: '110px', size: '80px' };

const Downloads = () => {
  const { notify } = use(AppContext);
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [sort, setSort] = useState({ key: 'last_played', asc: true });
  const [modal, setModal] = useState(null); // 'free' | 'folder' | null
  const [busy, setBusy] = useState(null); // text shown while a request runs
  const [path, setPath] = useState('');

  useEffect(() => {
    api('/storage').then(setData).catch(e => notify(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, []);

  const post = async (url, body, label) => {
    setBusy(label);
    try {
      setData(await api(url, { method: 'POST', body }));
      return true;
    } catch (e) {
      notify(e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const move = async (target) => {
    if (target?.trim() && await post('/storage/move', { path: target.trim() }, 'Moving…')) notify('Storage folder changed');
  };

  const changeFolder = async () => {
    if (!config.chooseFolder) {
      setPath(data.audio_dir);
      setModal('folder');
      return;
    }
    move(await config.chooseFolder());
  };

  const tracks = data?.tracks ?? [];
  const value = t => t[sort.key] ?? (sort.key === 'size' ? 0 : '');
  const sorted = [...tracks].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * (sort.asc ? 1 : -1);
  });
  const chosen = tracks.filter(t => selected.has(t.id));
  const chosenSize = chosen.reduce((sum, t) => sum + (t.size || 0), 0);
  const allSelected = tracks.length > 0 && chosen.length === tracks.length;
  const toggle = (id) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  const sortHeader = (key, label, width) => {
    const active = sort.key === key;
    const Icon = sort.asc ? ChevronUp : ChevronDown;
    return (
      <div role="columnheader" aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'} style={{ width, flex: width ? undefined : 1, minWidth: 0 }}>
        <button
          onClick={() => setSort({ key, asc: active ? !sort.asc : true })}
          style={{ ...headStyle, display: 'flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: active ? '#fff' : '#b3b3b3' }}
        >
          {label.toUpperCase()}
          {active && <Icon size={14} />}
        </button>
      </div>
    );
  };

  const limitGB = data?.limit ? data.limit / GB : '';
  const barMax = data?.limit || data?.total || 1;

  return (
    <div style={{ padding: '24px' }}>
      <h2 style={titleStyle}>Downloads</h2>
      {data && (
        <>
          <p style={{ ...mutedText, marginBottom: '8px' }}>
            Spotifree uses {formatBytes(data.used)} · {formatBytes(data.free)} free on this drive
            {data.limit ? ` · limit ${formatBytes(data.limit)}` : ''}
          </p>
          <div
            role="progressbar"
            aria-label={data.limit ? 'Space used of the storage limit' : 'Space used on this drive'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, (data.used / barMax) * 100))}
            style={{ height: '4px', backgroundColor: '#4d4d4d', borderRadius: '4px', overflow: 'hidden', maxWidth: '480px', marginBottom: '24px' }}
          >
            <div style={{ width: `${Math.min(100, (data.used / barMax) * 100)}%`, height: '100%', backgroundColor: '#1db954' }} />
          </div>

          <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap', marginBottom: '24px' }}>
            <div style={{ maxWidth: '320px' }}>
              <label htmlFor="storage-limit" style={labelStyle}>Storage limit</label>
              <select
                id="storage-limit"
                disabled={busy !== null}
                value={limitGB}
                onChange={(e) => post('/storage/limit', { limit: e.target.value ? Math.round(Number(e.target.value) * GB) : null }, 'Freeing space…')}
                style={{ ...inputStyle, width: 'auto', marginBottom: '8px' }}
              >
                <option value="">Off</option>
                {limitGB !== '' && !limitOptions.includes(limitGB) && <option value={limitGB}>{formatBytes(data.limit)}</option>}
                {limitOptions.map(n => <option key={n} value={n}>{n} GB</option>)}
              </select>
              <p style={{ fontSize: '14px', color: '#b3b3b3' }}>Songs you haven't played for longest are freed first; Liked Songs are never freed.</p>
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={labelStyle}>Storage folder</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <code style={{ wordBreak: 'break-all' }}>{data.audio_dir}</code>
                <button disabled={busy !== null} onClick={changeFolder} style={{ ...secondaryButton, opacity: busy ? 0.5 : 1 }}>Change folder</button>
              </div>
            </div>
          </div>
          <p role="status" style={{ ...mutedText, marginBottom: busy ? '16px' : 0 }}>{busy}</p>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', marginBottom: '8px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '12px', color: '#b3b3b3', fontSize: '14px', cursor: 'pointer', paddingLeft: '12px' }}>
              <input
                type="checkbox"
                checked={allSelected}
                disabled={tracks.length === 0}
                onChange={() => setSelected(allSelected ? new Set() : new Set(tracks.map(t => t.id)))}
                style={checkbox}
              />
              Select all
            </label>
            <button
              disabled={chosen.length === 0 || busy !== null}
              onClick={() => setModal('free')}
              style={{ ...primaryButton, opacity: chosen.length === 0 || busy ? 0.5 : 1 }}
            >
              Free space ({chosen.length})
            </button>
          </div>

          {tracks.length === 0 ? (
            <p style={mutedText}>No downloaded songs.</p>
          ) : (
            <div role="table" aria-label="Downloaded songs" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div role="row" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '0 12px', borderBottom: '1px solid #282828', paddingBottom: '8px' }}>
                <div role="columnheader" style={{ width: '16px' }}><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Select</span></div>
                {sortHeader('title', 'Title')}
                <div role="columnheader" style={{ ...headStyle, width: cols.playlists }}>PLAYLISTS</div>
                {sortHeader('added', 'Date added', cols.added)}
                {sortHeader('last_played', 'Last played', cols.last_played)}
                {sortHeader('size', 'Size', cols.size)}
              </div>
              {sorted.map(track => (
                <div
                  key={track.id}
                  role="row"
                  style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '12px', borderRadius: '8px', transition: 'background-color 0.2s' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#282828'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <div role="cell" style={{ display: 'flex' }}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${track.title}`}
                      checked={selected.has(track.id)}
                      onChange={() => toggle(track.id)}
                      style={checkbox}
                    />
                  </div>
                  <div role="cell" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <Cover image={track.miniature} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.title}</div>
                      <div style={{ fontSize: '14px', color: '#b3b3b3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.author}</div>
                    </div>
                  </div>
                  <div role="cell" style={{ width: cols.playlists, fontSize: '14px', color: '#b3b3b3' }}>{track.playlists?.length ?? 0}</div>
                  <div role="cell" style={{ width: cols.added, fontSize: '14px', color: '#b3b3b3' }}>{formatDate(track.added)}</div>
                  <div role="cell" style={{ width: cols.last_played, fontSize: '14px', color: '#b3b3b3' }}>{formatDate(track.last_played, 'Never')}</div>
                  <div role="cell" style={{ width: cols.size, fontSize: '14px', color: '#b3b3b3' }}>{formatBytes(track.size)}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {modal === 'free' && (
        <Modal title="Free space" onClose={() => setModal(null)}>
          <p style={{ color: '#b3b3b3', marginBottom: '16px' }}>
            Free {formatBytes(chosenSize)}? The songs stay in your playlists and download again when played.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" autoFocus onClick={() => setModal(null)} style={secondaryButton}>Cancel</button>
            <button type="button" onClick={async () => {
              setModal(null);
              if (await post('/storage/free', { track_ids: chosen.map(t => t.id) }, 'Freeing space…')) setSelected(new Set());
            }} style={primaryButton}>Free space</button>
          </div>
        </Modal>
      )}
      {modal === 'folder' && (
        <Modal title="Change folder" onClose={() => setModal(null)}>
          <form onSubmit={(e) => {
            e.preventDefault();
            setModal(null);
            move(path);
          }}>
            <label htmlFor="storage-path" style={labelStyle}>Full path of the new folder</label>
            <input
              id="storage-path"
              type="text"
              autoFocus
              value={path}
              onChange={(e) => setPath(e.target.value)}
              style={inputStyle}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button type="button" onClick={() => setModal(null)} style={secondaryButton}>Cancel</button>
              <button type="submit" style={primaryButton}>Move songs</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default Downloads;
