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


add('\n=== Live Supabase Auth and database prerequisites (public anon key only) ===');
{
  const login = await get(`${production}/login?authprobe=${Date.now()}`);
  let host = null;
  let anonKey = null;
  if (!login.error) {
    const scripts = [...login.body.matchAll(/<script[^>]+src="([^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));
    for (const src of scripts) {
      const result = await get(new URL(src, production).href);
      if (result.error) continue;
      const hostMatch = result.body.match(/https:\/\/([a-z0-9-]+)\.supabase\.co/i);
      const keyMatch = result.body.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
      if (hostMatch) host = hostMatch[1];
      if (keyMatch) anonKey = keyMatch[0];
      if (host && anonKey) break;
    }
  }
  if (!host || !anonKey) {
    add('Unable to extract the public Supabase URL/key pair from the live browser build.');
  } else {
    const base = `https://${host}.supabase.co`;
    const headers = { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' };
    add(`supabase_project=${host}`);
    add('key_value=[redacted]');
    for (const [label, path, options] of [
      ['auth_health', '/auth/v1/health', { headers }],
      ['auth_settings', '/auth/v1/settings', { headers }],
      ['database_readiness', '/rest/v1/rpc/auth_readiness', { method: 'POST', headers, body: '{}' }],
      ['anonymous_profiles', '/rest/v1/user_profiles?select=id&limit=1', { headers }],
      ['auth_invalid_credentials_probe', '/auth/v1/token?grant_type=password', { method: 'POST', headers, body: JSON.stringify({ email: 'pathify-auth-probe@example.invalid', password: 'not-a-real-account-password' }) }],
    ]) {
      add(`\n--- ${label} ---`);
      const result = await get(`${base}${path}`, options);
      if (result.error) { add(`error=${result.error}`); continue; }
      add(`HTTP ${result.response.status}`);
      const requestId = result.response.headers.get('sb-request-id') || result.response.headers.get('x-request-id');
      if (requestId) add(`request_id=${requestId}`);
      let body = redact(result.body);
      if (label === 'auth_settings') {
        try {
          const data = JSON.parse(result.body);
          const safe = {
            external: data.external,
            disable_signup: data.disable_signup,
            mailer_autoconfirm: data.mailer_autoconfirm,
            phone_autoconfirm: data.phone_autoconfirm,
            sms_autoconfirm: data.sms_autoconfirm,
            password_min_length: data.password_min_length,
            password_required_characters: data.password_required_characters,
            mailer_secure_email_change_enabled: data.mailer_secure_email_change_enabled,
            security_captcha_enabled: data.security_captcha_enabled,
            rate_limit: data.rate_limit,
          };
          body = JSON.stringify(safe, null, 2);
        } catch {}
      }
      add(body.slice(0, 6000));
    }
  }
}

const output = report.join('\n');
console.log(output);
await writeFile('/tmp/production-diagnostic-report.txt', output);
