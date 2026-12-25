import { writeFile } from 'node:fs/promises';

const production = process.env.PRODUCTION_URL || 'https://pathify-iq.vercel.app';
const report = [];
const add = (value = '') => report.push(String(value));
const redact = (value) => typeof value === 'string'
  ? value.replace(/sb_publishable_[A-Za-z0-9_-]+/g, '[publishable-key-redacted]')
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt-redacted]')
  : value;

async function get(url, options = {}) {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(45000), ...options });
    const body = await response.text();
    return { response, body };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

add(`Production deep diagnostics`);
add(`UTC: ${new Date().toISOString()}`);
add(`Production: ${production}`);
add();

add('=== Anonymous Vercel deployment metadata ===');
for (const name of [
  'pathify-iq.vercel.app',
  'pathify-logic6.vercel.app',
  'pathify-30l02cgss-logic6.vercel.app',
  'pathify-ir5qy9pt1-logic6.vercel.app',
  'pathify-a88buv3op-logic6.vercel.app',
]) {
  add(`\n--- GET deployment ${name} ---`);
  const result = await get(`https://api.vercel.com/v13/deployments/${name}?withGitRepoInfo=true`);
  if (result.error) { add(`error=${result.error}`); continue; }
  add(`HTTP ${result.response.status}`);
  add(redact(result.body.slice(0, 12000)));
}
add('\n--- GET alias pathify-iq.vercel.app ---');
{
  const result = await get('https://api.vercel.com/v4/aliases/pathify-iq.vercel.app');
  if (result.error) add(`error=${result.error}`);
  else { add(`HTTP ${result.response.status}`); add(redact(result.body.slice(0, 12000))); }
}

add('\n=== Live public route behavior ===');
for (const path of ['/login', '/signup', '/dashboard', '/auth/callback?code=invalid&next=%2Fdashboard', '/api/auth/status', '/auth/status']) {
  add(`\n--- ${path} ---`);
  const result = await get(`${production}${path}`, { headers: { 'cache-control': 'no-cache' } });
  if (result.error) { add(`error=${result.error}`); continue; }
  add(`HTTP ${result.response.status}`);
  for (const header of ['location', 'content-type', 'cache-control', 'x-vercel-cache', 'x-vercel-id', 'last-modified', 'x-matched-path']) {
    const value = result.response.headers.get(header);
    if (value) add(`${header}: ${value}`);
  }
  const text = result.body;
  add(`markers: repairedHeading=${text.includes('Welcome back.')} oldHeading=${text.includes('Welcome back to Pathify')} configDiagnostic=${text.includes('Authentication is not configured')} nextAuthStatus=${text.includes('Authentication deployment status')} notFound=${text.includes('404: This page could not be found')}`);
  if (result.response.status >= 300 && result.response.status < 400) add(`body=${redact(text.slice(0, 1000))}`);
}

add('\n=== Public browser configuration embedded in live scripts ===');
{
  const login = await get(`${production}/login?deep=${Date.now()}`);
  if (login.error) add(`login_error=${login.error}`);
  else {
    const scripts = [...login.body.matchAll(/<script[^>]+src="([^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));
    add(`script_count=${scripts.length}`);
    const hosts = new Set();
    const keyKinds = new Set();
    const matches = [];
    for (const src of scripts) {
      const url = new URL(src, production).href;
      const result = await get(url);
      if (result.error) { add(`script_error=${url}: ${result.error}`); continue; }
      const body = result.body;
      for (const host of body.matchAll(/https:\/\/([a-z0-9-]+)\.supabase\.co/gi)) hosts.add(`${host[1]}.supabase.co`);
      for (const key of body.matchAll(/sb_publishable_[A-Za-z0-9_-]+/g)) keyKinds.add(`publishable(length=${key[0].length})`);
      for (const token of body.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
        try {
          const payload = JSON.parse(Buffer.from(token[1], 'base64url').toString('utf8'));
          keyKinds.add(`jwt(role=${String(payload.role || 'missing')},ref=${String(payload.ref || 'missing')})`);
        } catch { keyKinds.add('jwt(undecodable)'); }
      }
      if (/supabase/i.test(body)) {
        const sanitized = redact(body);
        for (const term of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'createBrowserClient', 'supabaseUrl', 'supabaseKey']) {
          let index = sanitized.indexOf(term);
          if (index >= 0) matches.push(`${new URL(url).pathname} :: ${sanitized.slice(Math.max(0, index - 180), index + 320)}`);
        }
      }
    }
    add(`supabase_hosts=${JSON.stringify([...hosts])}`);
    add(`public_key_kinds=${JSON.stringify([...keyKinds])}`);
    add(`configuration_evidence_count=${matches.length}`);
    for (const match of matches.slice(0, 20)) add(match);
  }
}

const output = report.join('\n');
console.log(output);
await writeFile('/tmp/production-diagnostic-report.txt', output);
