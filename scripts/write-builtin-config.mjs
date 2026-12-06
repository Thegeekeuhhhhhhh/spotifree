// Writes backend/builtin_config.json (gitignored) from env vars so PyInstaller can bundle it.
// Never prints the values: CI logs are public.
import { writeFileSync } from 'fs';
import { fileURLToPath } from 'url';

// Local builds read the repo's .env; real env vars (CI secrets) take precedence over it.
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

const keys = {
  google_client_id: 'SPOTIFREE_GOOGLE_CLIENT_ID',
  google_client_secret: 'SPOTIFREE_GOOGLE_CLIENT_SECRET',
  spotify_client_id: 'SPOTIFREE_SPOTIFY_CLIENT_ID',
};
const config = Object.fromEntries(Object.entries(keys).map(([k, env]) => [k, (process.env[env] || '').trim()]));
writeFileSync(fileURLToPath(new URL('../backend/builtin_config.json', import.meta.url)), JSON.stringify(config, null, 2) + '\n');
console.log('builtin_config.json written; set:', Object.entries(config).map(([k, v]) => `${k}=${v ? 'yes' : 'no'}`).join(', '));
