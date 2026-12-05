import { use, useEffect, useRef, useState } from 'react';
import { api, config } from '../utils/api';
import { AppContext } from '../utils/context';
import { inputStyle, primaryButton, secondaryButton, titleStyle } from '../utils/styles';

const labelStyle = { display: 'block', fontSize: '14px', color: '#b3b3b3', marginBottom: '8px' };

const services = [
  { key: 'youtube', title: 'YouTube (Google)', fields: [
    { name: 'google_client_id', label: 'Client ID' },
    { name: 'google_client_secret', label: 'Client secret', secret: true },
  ] },
  { key: 'spotify', title: 'Spotify', fields: [
    { name: 'spotify_client_id', label: 'Client ID' },
  ] },
];

const Settings = () => {
  const { notify } = use(AppContext);
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({});
  const pollRef = useRef(null);

  const load = (data) => {
    setSettings(data);
    setForm({ google_client_id: data.google_client_id ?? '', google_client_secret: '', spotify_client_id: data.spotify_client_id ?? '' });
  };

  useEffect(() => {
    api('/settings').then(load).catch(e => notify(e.message));
    return () => clearInterval(pollRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, []);

  const save = async (service) => {
    const body = {};
    for (const f of service.fields) if (!f.secret || form[f.name]) body[f.name] = form[f.name].trim();
    try {
      load(await api('/settings', { method: 'POST', body }));
      notify('Settings saved');
    } catch (e) {
      notify(e.message);
    }
  };

  const connect = async (key) => {
    try {
      const { url } = await api(`/oauth/${key}/start`);
      config.openExternal(url);
      clearInterval(pollRef.current);
      let ticks = 0; // 60 x 2s = 2 minutes
      pollRef.current = setInterval(async () => {
        try {
          const data = await api('/settings');
          if (data.connected?.[key] || ++ticks >= 60) {
            clearInterval(pollRef.current);
            setSettings(data);
            if (!data.connected?.[key]) notify('Connection timed out');
          }
        } catch (e) {
          clearInterval(pollRef.current);
          notify(e.message);
        }
      }, 2000);
    } catch (e) {
      notify(e.message);
    }
  };

  const disconnect = async (key) => {
    try {
      await api(`/oauth/${key}/disconnect`, { method: 'POST' });
      setSettings(await api('/settings'));
    } catch (e) {
      notify(e.message);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '640px' }}>
      <h2 style={titleStyle}>Settings</h2>
      <p style={{ color: '#b3b3b3', marginBottom: '24px' }}>
        Connect your accounts to import private playlists and export to YouTube. Deezer playlists are imported by link only, no account needed.
      </p>
      {services.map(service => {
        const connected = settings?.connected?.[service.key];
        return (
          <section key={service.key} style={{ marginBottom: '32px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 'bold', marginBottom: '8px' }}>{service.title}</h3>
            <p style={{ fontSize: '14px', color: '#b3b3b3', marginBottom: '16px' }}>
              Create an OAuth app and register this redirect URI: <code>{`http://127.0.0.1:4444/oauth/${service.key}/callback`}</code>
            </p>
            <form onSubmit={(e) => { e.preventDefault(); save(service); }}>
              {service.fields.map(f => (
                <div key={f.name}>
                  <label htmlFor={f.name} style={labelStyle}>{f.label}</label>
                  <input
                    id={f.name}
                    type={f.secret ? 'password' : 'text'}
                    autoComplete="off"
                    placeholder={f.secret && settings?.google_client_secret_set ? '•••• saved' : ''}
                    value={form[f.name] ?? ''}
                    onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                    style={inputStyle}
                  />
                </div>
              ))}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button type="submit" disabled={!settings} style={primaryButton}>Save</button>
                {connected ? (
                  <button type="button" onClick={() => disconnect(service.key)} style={secondaryButton}>Disconnect</button>
                ) : (
                  <button type="button" disabled={!settings} onClick={() => connect(service.key)} style={secondaryButton}>Connect</button>
                )}
                <span role="status" style={{ fontSize: '14px', color: connected ? '#1db954' : '#b3b3b3' }}>
                  {settings ? (connected ? 'Connected' : 'Not connected') : ''}
                </span>
              </div>
            </form>
          </section>
        );
      })}
    </div>
  );
};

export default Settings;
