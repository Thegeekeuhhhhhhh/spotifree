import { use, useEffect, useId, useRef, useState } from 'react';
import { api } from '../utils/api';
import { AppContext } from '../utils/context';
import { inputStyle, linkButton, mutedText, primaryButton, secondaryButton } from '../utils/styles';
import {
  MAX_BATCH, SERVICE_NAMES, filterByName, hasOwnKeys, paginate, selectionKey, toggleSelection,
} from '../utils/importList';
import Cover from './Cover';
import Modal from './Modal';

const TABS = [
  { key: 'youtube', label: 'YouTube' },
  { key: 'spotify', label: 'Spotify' },
  { key: 'link', label: 'Link or file' },
];

const helpText = { fontSize: '14px', color: '#b3b3b3', marginBottom: '16px' };
const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const pageButton = { ...linkButton, textDecoration: 'none', color: '#b3b3b3' };
const disabledStyle = (disabled) => (disabled ? { opacity: 0.5, cursor: 'default' } : {});

// The original import form: a playlist link or a .json/.m3u file.
const LinkImport = ({ busy, start, onClose, autoFocus }) => {
  const [url, setUrl] = useState('');
  const fileRef = useRef(null);
  return (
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
        autoFocus={autoFocus}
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
  );
};

const PlaylistRow = ({ playlist, checked, onToggle }) => (
  <label
    style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 8px', borderRadius: '8px', cursor: 'pointer', transition: 'background-color 0.2s' }}
    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#282828'}
    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
  >
    <input type="checkbox" checked={checked} onChange={onToggle} style={{ accentColor: '#1db954', width: '16px', height: '16px', flexShrink: 0 }} />
    <Cover image={playlist.cover} size={40} />
    <div style={{ minWidth: 0, flex: 1 }}>
      <div style={{ fontWeight: '500', ...ellipsis }}>{playlist.name}</div>
      <div style={{ fontSize: '14px', color: '#b3b3b3' }}>
        {playlist.count == null ? 'Playlist' : `${playlist.count} song${playlist.count === 1 ? '' : 's'}`}
        {playlist.imported_playlist_id != null && (
          <span style={{ color: '#1db954', fontSize: '12px', fontWeight: '600', marginLeft: '8px' }}>Imported</span>
        )}
      </div>
    </div>
  </label>
);

// Tabs: the user's YouTube / Spotify playlists (pick several), or the original link/file import.
// `initialTab` undefined = first connected service, else "Link or file".
const ImportModal = ({ initialTab, onClose, onStarted }) => {
  const { notify, connect } = use(AppContext);
  const baseId = useId();
  const [tab, setTab] = useState(initialTab ?? null);
  const [settings, setSettings] = useState(null);
  const [lists, setLists] = useState({}); // service -> listing response or {error}; missing = loading
  const [selected, setSelected] = useState({});
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [tabChosen, setTabChosen] = useState(false); // after a tab click/arrow key, keep focus on the tabs

  useEffect(() => {
    api('/settings')
      .then(data => {
        setSettings(data);
        setTab(t => t ?? (Object.keys(SERVICE_NAMES).find(s => data.connected?.[s]) || 'link'));
      })
      .catch(e => {
        notify(e.message);
        setTab(t => t ?? 'link');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on open
  }, []);

  const connected = Boolean(settings?.connected?.[tab]);
  const listing = lists[tab];

  useEffect(() => {
    if (!connected || listing) return;
    let stale = false;
    api(`/me/${tab}/playlists`)
      .then(r => r, e => ({ error: e.message }))
      .then(r => { if (!stale) setLists(l => ({ ...l, [tab]: r })); });
    return () => { stale = true; };
  }, [tab, connected, listing]);

  const start = async (request) => {
    setBusy(true);
    try {
      onStarted((await request()).job_id);
      onClose();
    } catch (e) {
      notify(e.message); // includes 409 "An import is already running"
    } finally {
      setBusy(false);
    }
  };

  const selectTab = (key) => {
    setTab(key);
    setTabChosen(true);
    setQuery('');
    setPage(1);
  };

  const onTabKey = (e) => {
    const i = TABS.findIndex(t => t.key === tab);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length].key;
    selectTab(next);
    document.getElementById(`${baseId}-tab-${next}`)?.focus();
  };

  const connectHere = async (key) => {
    const data = await connect(key, false); // already in the import window: no "connected" pop-up
    if (!data) return;
    setSettings(data);
    setLists(l => ({ ...l, [key]: undefined })); // reload (Reconnect adds Liked Songs)
  };

  const picks = Object.values(selected);
  const tooMany = picks.length > MAX_BATCH;

  const servicePanel = () => {
    const name = SERVICE_NAMES[tab];
    if (!settings) return <p role="status" style={helpText}>Loading…</p>;
    if (!connected) {
      const canConnect = Boolean(settings.builtin?.[tab]) || hasOwnKeys(tab, settings);
      return canConnect ? (
        <>
          <p style={helpText}>Connect your {name} account to see your playlists here.</p>
          <button type="button" onClick={() => connectHere(tab)} style={{ ...primaryButton, marginBottom: '16px' }}>Connect</button>
        </>
      ) : (
        <p style={helpText}>This build has no built-in {name} keys. Add your own in Settings, or use “Link or file”.</p>
      );
    }
    if (!listing) return <p role="status" style={helpText}>Loading your playlists…</p>;
    if (listing.error) {
      return (
        <p role="alert" style={helpText}>
          Couldn’t load your playlists: {listing.error}{' '}
          <button type="button" onClick={() => setLists(l => ({ ...l, [tab]: undefined }))} style={linkButton}>Try again</button>
        </p>
      );
    }
    const shown = paginate(filterByName(listing.playlists ?? [], query), page);
    return (
      <>
        {listing.needs_reconnect && (
          <p style={helpText}>
            Reconnect to show Liked Songs.{' '}
            <button type="button" onClick={() => connectHere(tab)} style={linkButton}>Reconnect</button>
          </p>
        )}
        <input
          type="search"
          aria-label={`Search your ${name} playlists`}
          placeholder="Search playlists"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPage(1); }}
          style={inputStyle}
        />
        {shown.items.length === 0 ? (
          <p style={helpText}>{query.trim() ? `No playlists match “${query.trim()}”.` : 'No playlists found.'}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '16px' }}>
            {shown.items.map(p => {
              const key = selectionKey(tab, p.id);
              return (
                <PlaylistRow
                  key={key}
                  playlist={p}
                  checked={key in selected}
                  onToggle={() => setSelected(s => toggleSelection(s, tab, p))}
                />
              );
            })}
          </div>
        )}
        {shown.pages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', fontSize: '14px', ...mutedText, marginBottom: '16px' }}>
            <button type="button" aria-label="Previous page" disabled={shown.page === 1} onClick={() => setPage(shown.page - 1)} style={{ ...pageButton, ...disabledStyle(shown.page === 1) }}>‹ Previous</button>
            <span aria-hidden="true">·</span>
            <span>Page {shown.page} of {shown.pages}</span>
            <span aria-hidden="true">·</span>
            <button type="button" aria-label="Next page" disabled={shown.page === shown.pages} onClick={() => setPage(shown.page + 1)} style={{ ...pageButton, ...disabledStyle(shown.page === shown.pages) }}>Next ›</button>
          </div>
        )}
      </>
    );
  };

  return (
    <Modal title="Import playlist" onClose={onClose} width="560px">
      <div role="tablist" aria-label="Import from" style={{ display: 'flex', gap: '24px', marginBottom: '16px' }}>
        {TABS.map(t => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              id={`${baseId}-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${baseId}-panel`}
              tabIndex={active || (tab === null && t.key === 'youtube') ? 0 : -1}
              onClick={() => selectTab(t.key)}
              onKeyDown={onTabKey}
              style={{
                color: active ? '#fff' : '#b3b3b3', background: 'none', border: 'none', cursor: 'pointer',
                fontSize: '16px', fontWeight: active ? '600' : '400', padding: '8px 0',
                borderBottom: `2px solid ${active ? '#1db954' : 'transparent'}`, borderRadius: 0,
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={tab ? `${baseId}-tab-${tab}` : undefined}>
        {tab === null ? (
          <p role="status" style={helpText}>Loading…</p>
        ) : tab === 'link' ? (
          <LinkImport busy={busy} start={start} onClose={onClose} autoFocus={!tabChosen} />
        ) : (
          <>
            {servicePanel()}
            {picks.some(p => p.imported) && (
              <p style={{ fontSize: '12px', color: '#b3b3b3', marginBottom: '8px' }}>Already imported playlists get only their new songs.</p>
            )}
            {tooMany && (
              <p role="alert" style={{ fontSize: '12px', color: '#b3b3b3', marginBottom: '8px' }}>You can import up to {MAX_BATCH} playlists at a time.</p>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <button type="button" onClick={onClose} style={secondaryButton}>Cancel</button>
              <button
                type="button"
                disabled={busy || picks.length === 0 || tooMany}
                onClick={() => start(() => api('/import/batch', { method: 'POST', body: { items: picks.map(({ service, id, name }) => ({ service, id, name })) } }))}
                style={{ ...primaryButton, ...disabledStyle(busy || picks.length === 0 || tooMany) }}
              >
                Import {picks.length} playlist{picks.length === 1 ? '' : 's'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

export default ImportModal;
