// Regenerates src/lib/supabase.config.js from .env, so the phone app and the web app have accounts
// baked in without needing GitHub secrets. Run after changing VITE_SUPABASE_URL / VITE_SUPABASE_KEY:
//   node scripts/make-supabase-config.mjs
// The publishable (anon) key belongs in client apps; row-level security (supabase/setup.sql) protects
// each person's data. Never put the secret / service_role key in .env or here.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
try {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {
  console.error('No .env found. Copy .env.example to .env and fill in your Supabase details first.');
  process.exit(1);
}

const url = (env.VITE_SUPABASE_URL || '').trim();
const key = (env.VITE_SUPABASE_KEY || '').trim();
if (!url || !key) {
  console.error('.env is missing VITE_SUPABASE_URL or VITE_SUPABASE_KEY.');
  process.exit(1);
}
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const out = `// Mantify's Supabase project address and publishable (anon) key, baked in so accounts work in every
// build - the phone app and the web app - with no extra setup. This key is MEANT to live in client
// apps: the database's row-level security (supabase/setup.sql) is what protects each person's data.
// It is NOT the secret / service_role key - never put that here.
//
// .env (VITE_SUPABASE_URL / VITE_SUPABASE_KEY) still wins when present. To point Mantify at another
// project, change .env and run: node scripts/make-supabase-config.mjs  (or just edit the two lines).
export const SUPABASE_URL = '${esc(url)}';
export const SUPABASE_KEY = '${esc(key)}';
`;
writeFileSync(join(root, 'src', 'lib', 'supabase.config.js'), out);
console.log('Wrote src/lib/supabase.config.js  (url length %d, key length %d)', url.length, key.length);
