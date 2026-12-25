import { escapePostgrestFilterTerm, sanitizeExternalUrl } from './security';

export const OPPORTUNITY_TYPES = [
  'jobs_remote', 'jobs_hybrid', 'jobs_onsite', 'internships', 'conferences',
  'fellowships', 'events', 'startup_funding', 'grants', 'scholarships', 'hackathons',
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const CATALOG_SORTS = ['newest', 'deadline', 'title'] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export const WORK_MODES = ['remote', 'hybrid', 'onsite', 'online', 'unknown'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export interface OpportunityRequirements {
  educationLevels?: string[];
  fieldsOfStudy?: string[];
  nationalities?: string[];
  residency?: string[];
  minimumAge?: number | null;
  maximumAge?: number | null;
  minimumGpa?: number | null;
  minimumExperienceYears?: number | null;
  academicLevels?: string[];
  fundingCoverage?: string[];
  sourceText?: string | null;
}

export interface Opportunity {
  id: string;
  application_url: string;
  source_url: string | null;
  canonical_url: string | null;
  title: string;
  organization: string;
  location: string | null;
  opportunity_type: string;
  work_mode: WorkMode;
  skills_required: string[];
  verification_status: 'high' | 'review_recommended' | 'pending_review' | 'rejected';
  discovered_at: string | null;
  first_seen_at: string | null;
  deadline: string | null;
  amount: string | null;
  description: string | null;
  source_domain: string | null;
  source_platform: string | null;
  requirements: OpportunityRequirements;
  last_checked_at: string | null;
  is_active: boolean;
  record_kind: 'opportunity' | 'source_portal';
}

export interface CatalogQuery {
  q: string;
  type: OpportunityType | '';
  location: string;
  skill: string;
  workMode: WorkMode | '';
  includeExpired: boolean;
  sort: CatalogSort;
  page: number;
  pageSize: number;
}

export interface CatalogResponse {
  items: Opportunity[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  filters: CatalogQuery;
  source: 'supabase';
}

const text = (value: unknown, max = 200): string => typeof value === 'string' ? value.trim().slice(0, max) : '';

function strings(value: unknown, max = 40): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean).slice(0, max);
}

export function parseRequirements(value: unknown): OpportunityRequirements {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const number = (key: string, min: number, max: number): number | null => {
    const candidate = record[key];
    return typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= min && candidate <= max ? candidate : null;
  };
  return {
    educationLevels: strings(record.educationLevels),
    fieldsOfStudy: strings(record.fieldsOfStudy),
    nationalities: strings(record.nationalities),
    residency: strings(record.residency),
    minimumAge: number('minimumAge', 0, 120),
    maximumAge: number('maximumAge', 0, 120),
    minimumGpa: number('minimumGpa', 0, 100),
    minimumExperienceYears: number('minimumExperienceYears', 0, 80),
    academicLevels: strings(record.academicLevels),
    fundingCoverage: strings(record.fundingCoverage),
    sourceText: text(record.sourceText, 2000) || null,
  };
}

export function normalizeOpportunity(row: Record<string, unknown>): Opportunity | null {
  const url = sanitizeExternalUrl(row.application_url);
  const title = text(row.title);
  const organization = text(row.organization);
  const type = text(row.opportunity_type, 60);
  if (!url || !title || !organization || !(OPPORTUNITY_TYPES as readonly string[]).includes(type)) return null;
  const verification = text(row.verification_status, 40);
  const workMode = text(row.work_mode, 20);
  return {
    id: url,
    application_url: url,
    source_url: sanitizeExternalUrl(row.source_url),
    canonical_url: sanitizeExternalUrl(row.canonical_url),
    title,
    organization,
    location: text(row.location) || null,
    opportunity_type: type,
    work_mode: (WORK_MODES as readonly string[]).includes(workMode) ? workMode as WorkMode : 'unknown',
    skills_required: strings(row.skills_required),
    verification_status: verification === 'high' || verification === 'review_recommended' || verification === 'pending_review' || verification === 'rejected' ? verification : 'review_recommended',
    discovered_at: text(row.discovered_at, 40) || null,
    first_seen_at: text(row.first_seen_at, 40) || null,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(text(row.deadline, 20)) ? text(row.deadline, 20) : null,
    amount: text(row.amount, 100) || null,
    description: text(row.description, 4000) || null,
    source_domain: text(row.source_domain, 255) || null,
    source_platform: text(row.source_platform, 80) || null,
    requirements: parseRequirements(row.requirements),
    last_checked_at: text(row.last_checked_at, 40) || null,
    is_active: row.is_active !== false,
    record_kind: row.record_kind === 'source_portal' ? 'source_portal' : 'opportunity',
  };
}

export function parseCatalogQuery(params: URLSearchParams): { ok: true; value: CatalogQuery } | { ok: false; error: string } {
  const pageRaw = params.get('page') ?? '1';
  const pageSizeRaw = params.get('pageSize') ?? '12';
  const page = Number(pageRaw);
  const pageSize = Number(pageSizeRaw);
  if (!Number.isInteger(page) || page < 1 || page > 10000) return { ok: false, error: 'page must be an integer from 1 to 10000.' };
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return { ok: false, error: 'pageSize must be an integer from 1 to 50.' };
  const type = params.get('type') ?? '';
  if (type && !(OPPORTUNITY_TYPES as readonly string[]).includes(type)) return { ok: false, error: 'Unsupported opportunity type.' };
  const workMode = params.get('workMode') ?? '';
  if (workMode && !(WORK_MODES as readonly string[]).includes(workMode)) return { ok: false, error: 'Unsupported work mode.' };
  const sort = params.get('sort') ?? 'newest';
  if (!(CATALOG_SORTS as readonly string[]).includes(sort)) return { ok: false, error: 'Unsupported sort order.' };
  return {
    ok: true,
    value: {
      q: text(params.get('q'), 100),
      type: type as OpportunityType | '',
      location: text(params.get('location'), 100),
      skill: text(params.get('skill'), 100),
      workMode: workMode as WorkMode | '',
      includeExpired: params.get('includeExpired') === 'true',
      sort: sort as CatalogSort,
      page,
      pageSize,
    },
  };
}

export function safeSearchPattern(value: string): string {
  const escaped = escapePostgrestFilterTerm(value).replace(/"/g, '');
  return `%${escaped}%`;
}

export function isOpportunityVisible(row: Pick<Opportunity, 'record_kind' | 'is_active' | 'verification_status' | 'deadline'>, now = new Date()): boolean {
  if (row.record_kind !== 'opportunity' || !row.is_active || row.verification_status === 'rejected') return false;
  if (!row.deadline) return true;
  return row.deadline >= now.toISOString().slice(0, 10);
}
