// Shared inline styles, copied from the original "Create New Playlist" modal so new UI looks native.
export const inputStyle = {
  width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #ccc',
  backgroundColor: '#222', color: '#fff', fontSize: '16px', marginBottom: '16px',
};

export const secondaryButton = {
  padding: '8px 16px', borderRadius: '8px', backgroundColor: '#ccc', border: 'none', cursor: 'pointer',
};

export const primaryButton = {
  padding: '8px 16px', borderRadius: '8px', backgroundColor: '#1db954', color: '#fff',
  border: 'none', cursor: 'pointer',
};

export const titleStyle = { fontSize: '32px', fontWeight: 'bold', marginBottom: '16px' };

export const mutedText = { color: '#b3b3b3' };

export const iconButton = { background: 'none', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 };

// Inline text action ("Browse playlists", "Reconnect"), sized for 14px helper text.
export const linkButton = {
  background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#fff',
  textDecoration: 'underline', fontSize: '14px', fontWeight: '400',
};
