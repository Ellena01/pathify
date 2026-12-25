import { createTimeoutFetch, isTimeoutError, withTimeout } from '@/lib/http';
import {
  inspectSupabasePublicConfig,
  type SupabaseConfigInspection,
} from '@/utils/supabase/config';
import { inspectSiteUrl, PRODUCTION_SITE_URL } from '@/lib/site-url';

export interface DatabaseReadinessChecks {
  profilesTable: boolean;
  signupTrigger: boolean;
  handleNewUserFunction: boolean;
  profilesRlsEnabled: boolean;
  selectPolicy: boolean;
  insertPolicy: boolean;
  updatePolicy: boolean;
  requiredProfileColumns: boolean;
}

export interface AuthReadinessReport {
  service: 'pathify-auth';
  ready: boolean;
  deployment: {
    commitSha: string | null;
    environment: string;
  };
  configuration: {
    server: Omit<SupabaseConfigInspection, 'config'>;
    siteUrl: ReturnType<typeof inspectSiteUrl>;
    serviceRoleKeyConfigured: boolean;
    cronSecretConfigured: boolean;
  };
  auth: {
    status: 'ready' | 'not_configured' | 'unreachable' | 'key_rejected' | 'unexpected_response';
    reachable: boolean;
    credentialsAccepted: boolean;
    signupEnabled: boolean | null;
    emailConfirmationRequired: boolean | null;
    emailProviderEnabled: boolean | null;
    httpStatus: number | null;
  };
  database: {
    status: 'ready' | 'missing_migration' | 'unavailable' | 'not_checked' | 'incomplete';
    checks: DatabaseReadinessChecks | null;
  };
  actions: string[];
}

interface ReadinessOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

function safeConfig(inspection: SupabaseConfigInspection): Omit<SupabaseConfigInspection, 'config'> {
  return {
    configured: inspection.configured,
    url: inspection.url,
    anonKey: inspection.anonKey,
    issues: inspection.issues,
  };
}

function unavailableAuth(status: AuthReadinessReport['auth']['status']): AuthReadinessReport['auth'] {
  return {
    status,
    reachable: false,
    credentialsAccepted: false,
    signupEnabled: null,
    emailConfirmationRequired: null,
    emailProviderEnabled: null,
    httpStatus: null,
  };
}

function parseDatabaseChecks(value: unknown): DatabaseReadinessChecks | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const keys: (keyof DatabaseReadinessChecks)[] = [
    'profilesTable', 'signupTrigger', 'handleNewUserFunction', 'profilesRlsEnabled',
    'selectPolicy', 'insertPolicy', 'updatePolicy', 'requiredProfileColumns',
  ];
  if (!keys.every((key) => typeof row[key] === 'boolean')) return null;
  return Object.fromEntries(keys.map((key) => [key, row[key]])) as unknown as DatabaseReadinessChecks;
}

export async function getAuthReadiness(options: ReadinessOptions = {}): Promise<AuthReadinessReport> {
  const timeoutMs = options.timeoutMs ?? 4500;
  const inspection = inspectSupabasePublicConfig();
  const siteUrl = inspectSiteUrl();
  const actions: string[] = [];
  const report: AuthReadinessReport = {
    service: 'pathify-auth',
    ready: false,
    deployment: {
      commitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      environment: process.env.VERCEL_ENV ?? 'local',
    },
    configuration: {
      server: safeConfig(inspection),
      siteUrl,
      serviceRoleKeyConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
      cronSecretConfigured: Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16),
    },
    auth: unavailableAuth('not_configured'),
    database: { status: 'not_checked', checks: null },
    actions,
  };

  if (!inspection.config) {
    for (const issue of inspection.issues) actions.push(issue.message);
    return report;
  }

  const config = inspection.config;
  const boundedFetch = createTimeoutFetch(timeoutMs, options.fetch ?? fetch);
  try {
    const response = await withTimeout(boundedFetch(`${config.url}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
      },
      cache: 'no-store',
    }), timeoutMs + 100, 'Supabase Auth settings check');
    report.auth.httpStatus = response.status;
    report.auth.reachable = true;

    if (response.status === 401 || response.status === 403) {
      report.auth.status = 'key_rejected';
      actions.push('Supabase rejected the public anon key. Copy the Project URL and anon/publishable key from the same project, update Vercel, and redeploy.');
      return report;
    }
    if (!response.ok) {
      report.auth.status = 'unexpected_response';
      actions.push(`The Supabase Auth settings endpoint returned HTTP ${response.status}. Verify that NEXT_PUBLIC_SUPABASE_URL is the project origin and the project is not paused.`);
      return report;
    }

    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      report.auth.status = 'unexpected_response';
      actions.push('The Supabase Auth settings response was invalid. Check the Project URL and Auth service health.');
      return report;
    }
    const settings = body as Record<string, unknown>;
    const external = settings.external && typeof settings.external === 'object' && !Array.isArray(settings.external)
      ? settings.external as Record<string, unknown>
      : {};
    report.auth = {
      status: 'ready',
      reachable: true,
      credentialsAccepted: true,
      signupEnabled: typeof settings.disable_signup === 'boolean' ? !settings.disable_signup : null,
      emailConfirmationRequired: typeof settings.mailer_autoconfirm === 'boolean' ? !settings.mailer_autoconfirm : null,
      emailProviderEnabled: typeof external.email === 'boolean' ? external.email : null,
      httpStatus: response.status,
    };
  } catch (error) {
    report.auth = unavailableAuth('unreachable');
    actions.push(isTimeoutError(error)
      ? 'The Supabase project URL did not respond before the timeout. Verify the project URL, project status, DNS, and network connectivity.'
      : 'The Supabase project URL could not be reached. Verify NEXT_PUBLIC_SUPABASE_URL and that the Supabase project is active.');
    return report;
  }

  try {
    const response = await withTimeout(boundedFetch(`${config.url}/rest/v1/rpc/auth_readiness`, {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      cache: 'no-store',
    }), timeoutMs + 100, 'Supabase database readiness check');
    if (response.status === 404) {
      report.database.status = 'missing_migration';
      actions.push('The auth_readiness database function is missing. Apply supabase/migrations/20261225_auth_readiness.sql and any earlier pending migrations in order.');
    } else if (!response.ok) {
      report.database.status = 'unavailable';
      actions.push(`The database readiness RPC returned HTTP ${response.status}. Verify the anon key and apply the documented migrations.`);
    } else {
      const checks = parseDatabaseChecks(await response.json());
      if (!checks) {
        report.database.status = 'incomplete';
        actions.push('The auth_readiness function returned an unexpected response. Reapply the latest auth readiness migration.');
      } else {
        report.database.checks = checks;
        report.database.status = Object.values(checks).every(Boolean) ? 'ready' : 'incomplete';
        if (report.database.status !== 'ready') {
          actions.push('One or more signup/profile database prerequisites are missing. Apply the documented migrations and verify the on_auth_user_created trigger and user_profiles RLS policies.');
        }
      }
    }
  } catch {
    report.database.status = 'unavailable';
    actions.push('The database readiness service could not be reached. Authentication may work, but registration/profile creation is not verified.');
  }

  if (report.auth.signupEnabled === false) actions.push('Enable new user signups in Supabase Authentication settings.');
  if (report.auth.emailProviderEnabled === false) actions.push('Enable the Email provider in Supabase Authentication providers.');
  if (!siteUrl.valid) actions.push(`${siteUrl.issue} For this deployment use ${PRODUCTION_SITE_URL}.`);
  else if (siteUrl.origin !== PRODUCTION_SITE_URL && report.deployment.environment === 'production') {
    actions.push(`NEXT_PUBLIC_SITE_URL is ${siteUrl.origin}, but the confirmed production origin is ${PRODUCTION_SITE_URL}. Set the canonical production URL and redeploy.`);
  }
  if (!report.configuration.serviceRoleKeyConfigured) {
    actions.push('SUPABASE_SERVICE_ROLE_KEY is missing. Registration and login do not require it, but secure server-side ingestion and administration do. Add it only as a server-side Vercel variable.');
  }

  report.ready = report.auth.status === 'ready' &&
    report.auth.signupEnabled !== false &&
    report.auth.emailProviderEnabled !== false &&
    report.database.status === 'ready' &&
    siteUrl.valid &&
    report.configuration.serviceRoleKeyConfigured;
  return report;
}
