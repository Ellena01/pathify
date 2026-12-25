export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

export type SupabaseConfigVariable =
  | 'NEXT_PUBLIC_SUPABASE_URL'
  | 'NEXT_PUBLIC_SUPABASE_ANON_KEY';

export type SupabaseConfigIssueCode =
  | 'missing_url'
  | 'invalid_url'
  | 'placeholder_url'
  | 'url_has_path'
  | 'missing_anon_key'
  | 'invalid_anon_key'
  | 'placeholder_anon_key'
  | 'service_role_key'
  | 'secret_key'
  | 'project_key_mismatch';

export interface SupabaseConfigIssue {
  variable: SupabaseConfigVariable;
  code: SupabaseConfigIssueCode;
  message: string;
}

export type SupabaseKeyType = 'legacy_anon_jwt' | 'publishable' | 'local_test' | 'invalid' | 'missing';

export interface SupabaseConfigInspection {
  configured: boolean;
  config: SupabasePublicConfig | null;
  url: {
    present: boolean;
    valid: boolean;
    host: string | null;
  };
  anonKey: {
    present: boolean;
    valid: boolean;
    type: SupabaseKeyType;
  };
  issues: SupabaseConfigIssue[];
}

export interface SupabaseConfigInput {
  url?: string;
  anonKey?: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const PLACEHOLDER_URL_PARTS = [
  'your-project-id',
  'your_project_id',
  'your-project',
  'your_project',
  'project-ref',
  'project_ref',
  '<project',
  '...',
];
const PLACEHOLDER_KEY_PARTS = [
  'your_supabase_anon_key',
  'your-supabase-anon-key',
  'your_anon_key',
  'your-anon-key',
  'replace_me',
  'replace-me',
  'changeme',
  '...',
];

function isLocalUrl(url: URL): boolean {
  return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
}

function hasPlaceholder(value: string, parts: string[]): boolean {
  const lower = value.toLowerCase();
  return parts.some((part) => lower.includes(part));
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = globalThis.atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function standardProjectRef(url: URL): string | null {
  const labels = url.hostname.toLowerCase().split('.');
  if (labels.length === 3 && labels[1] === 'supabase' && labels[2] === 'co') return labels[0];
  return null;
}

/**
 * Validate public build-time configuration without ever returning a key.
 *
 * Supabase accepts legacy anon JWTs and newer sb_publishable_* keys. A
 * service-role JWT or sb_secret_* key is never a valid browser key. Local
 * development keeps a permissive test key only on loopback HTTP URLs.
 */
export function inspectSupabasePublicConfig(input?: SupabaseConfigInput): SupabaseConfigInspection {
  const rawUrl = input ? input.url : process.env.NEXT_PUBLIC_SUPABASE_URL;
  const rawKey = input ? input.anonKey : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const url = rawUrl?.trim() ?? '';
  const anonKey = rawKey?.trim() ?? '';
  const issues: SupabaseConfigIssue[] = [];
  let parsedUrl: URL | null = null;
  let urlValid = false;
  let keyValid = false;
  let keyType: SupabaseKeyType = 'missing';
  let keyProjectRef: string | null = null;

  if (!url) {
    issues.push({
      variable: 'NEXT_PUBLIC_SUPABASE_URL',
      code: 'missing_url',
      message: 'NEXT_PUBLIC_SUPABASE_URL is missing. Set it to the Supabase Project URL.',
    });
  } else {
    try {
      parsedUrl = new URL(url);
      if (parsedUrl.username || parsedUrl.password) {
        throw new Error('credentials in URL');
      }
      const validProtocol = parsedUrl.protocol === 'https:' || isLocalUrl(parsedUrl);
      if (!validProtocol) throw new Error('unsupported protocol');

      if (hasPlaceholder(parsedUrl.hostname, PLACEHOLDER_URL_PARTS)) {
        issues.push({
          variable: 'NEXT_PUBLIC_SUPABASE_URL',
          code: 'placeholder_url',
          message: 'NEXT_PUBLIC_SUPABASE_URL still contains a placeholder. Use the real Supabase Project URL.',
        });
      } else if ((parsedUrl.pathname && parsedUrl.pathname !== '/') || parsedUrl.search || parsedUrl.hash) {
        issues.push({
          variable: 'NEXT_PUBLIC_SUPABASE_URL',
          code: 'url_has_path',
          message: 'NEXT_PUBLIC_SUPABASE_URL must be the project origin only, without /rest/v1, /auth/v1, a query, or a fragment.',
        });
      } else {
        urlValid = true;
      }
    } catch {
      issues.push({
        variable: 'NEXT_PUBLIC_SUPABASE_URL',
        code: 'invalid_url',
        message: 'NEXT_PUBLIC_SUPABASE_URL is not a valid HTTPS project URL (loopback HTTP is allowed for local development only).',
      });
    }
  }

  if (!anonKey) {
    issues.push({
      variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      code: 'missing_anon_key',
      message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY is missing. Set it to the project’s public anon or publishable key.',
    });
  } else if (hasPlaceholder(anonKey, PLACEHOLDER_KEY_PARTS)) {
    keyType = 'invalid';
    issues.push({
      variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      code: 'placeholder_anon_key',
      message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY still contains a placeholder. Replace it with the real public anon or publishable key.',
    });
  } else if (anonKey.startsWith('sb_secret_')) {
    keyType = 'invalid';
    issues.push({
      variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      code: 'secret_key',
      message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY contains a secret key. Remove it from every NEXT_PUBLIC variable and rotate it; use the public publishable key instead.',
    });
  } else if (anonKey.startsWith('sb_publishable_')) {
    keyType = 'publishable';
    keyValid = anonKey.length > 'sb_publishable_'.length + 10;
    if (!keyValid) {
      issues.push({
        variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
        code: 'invalid_anon_key',
        message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY has an invalid publishable key format.',
      });
    }
  } else {
    const payload = decodeJwtPayload(anonKey);
    if (payload) {
      const role = typeof payload.role === 'string' ? payload.role : '';
      if (role === 'service_role') {
        keyType = 'invalid';
        issues.push({
          variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
          code: 'service_role_key',
          message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY contains a service-role key. Remove it from the browser configuration, rotate it, and use the public anon key instead.',
        });
      } else if (role !== 'anon') {
        keyType = 'invalid';
        issues.push({
          variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
          code: 'invalid_anon_key',
          message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY must be a legacy anon JWT with role=anon or an sb_publishable_* key.',
        });
      } else {
        keyType = 'legacy_anon_jwt';
        keyValid = true;
        keyProjectRef = typeof payload.ref === 'string' && payload.ref ? payload.ref : null;
      }
    } else if (parsedUrl && isLocalUrl(parsedUrl)) {
      // Allows deterministic local proxy/session tests without real credentials.
      keyType = 'local_test';
      keyValid = true;
    } else {
      keyType = 'invalid';
      issues.push({
        variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
        code: 'invalid_anon_key',
        message: 'NEXT_PUBLIC_SUPABASE_ANON_KEY is not a valid legacy anon JWT or sb_publishable_* key.',
      });
    }
  }

  const projectRef = parsedUrl ? standardProjectRef(parsedUrl) : null;
  if (urlValid && keyValid && projectRef && keyProjectRef && projectRef !== keyProjectRef) {
    issues.push({
      variable: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      code: 'project_key_mismatch',
      message: 'The anon key belongs to a different Supabase project than NEXT_PUBLIC_SUPABASE_URL. Copy both values from the same Supabase project.',
    });
    keyValid = false;
  }

  const configured = Boolean(urlValid && keyValid && issues.length === 0);
  return {
    configured,
    config: configured && parsedUrl ? { url: parsedUrl.origin, anonKey } : null,
    url: {
      present: Boolean(url),
      valid: urlValid,
      host: parsedUrl?.host ?? null,
    },
    anonKey: {
      present: Boolean(anonKey),
      valid: keyValid,
      type: keyType,
    },
    issues,
  };
}

/**
 * Read and validate public configuration without ever printing its values.
 * Returning null lets public pages render an honest configuration state while
 * protected routes fail closed.
 */
export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  return inspectSupabasePublicConfig().config;
}

export function requireSupabasePublicConfig(): SupabasePublicConfig {
  const inspection = inspectSupabasePublicConfig();
  if (!inspection.config) {
    throw new Error(
      inspection.issues.map((issue) => issue.message).join(' ') ||
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
    );
  }
  return inspection.config;
}

export function supabaseConfigurationMessage(): string | null {
  const inspection = inspectSupabasePublicConfig();
  if (inspection.config) return null;
  const detail = inspection.issues.map((issue) => issue.message).join(' ');
  return `Authentication is not configured for this deployment. ${detail} Update the Vercel Production environment variables and redeploy.`;
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}
