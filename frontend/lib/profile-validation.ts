import { z } from 'zod';
import type { CanonicalPassport } from '@/app/types/passport';

const short = z.string().trim().max(160);
const optionalUrl = z.string().trim().max(500).refine((value) => {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:'; }
  catch { return false; }
}, 'Use a valid http(s) URL');

const educationSchema = z.object({
  institution: short.optional(),
  program: short.optional(),
  field: short.optional(),
  level: short.optional(),
  graduationYear: z.string().trim().regex(/^(|\d{4}|present)$/i, 'Use a four-digit year or present').optional(),
}).strict();

const experienceSchema = z.object({
  id: z.string().min(1).max(80),
  title: short,
  company: short,
  startDate: z.string().trim().max(30),
  endDate: z.string().trim().max(30),
  current: z.boolean(),
  description: z.string().trim().max(2000),
}).strict().superRefine((item, context) => {
  if (!item.title || !item.company) context.addIssue({ code: 'custom', message: 'Experience needs a title and organization' });
  if (!item.startDate || Number.isNaN(Date.parse(item.startDate))) context.addIssue({ code: 'custom', message: 'Experience needs a valid start date' });
  if (!item.current && item.endDate && Number.isNaN(Date.parse(item.endDate))) context.addIssue({ code: 'custom', message: 'End date is invalid' });
  if (!item.current && item.endDate && item.startDate && Date.parse(item.endDate) < Date.parse(item.startDate)) {
    context.addIssue({ code: 'custom', message: 'End date must be after the start date' });
  }
});

const projectSchema = z.object({
  id: z.string().min(1).max(80),
  name: short,
  description: z.string().trim().max(2000),
  url: optionalUrl.optional(),
  skills: z.array(short).max(30),
}).strict().superRefine((item, context) => {
  if (!item.name) context.addIssue({ code: 'custom', message: 'A project needs a name' });
});

const certificationSchema = z.object({
  id: z.string().min(1).max(80),
  name: short.refine((value) => value.length > 0, 'Certification needs a name'),
  issuer: short,
  year: z.string().trim().regex(/^(|\d{4}|present)$/i),
}).strict();

export const passportMetadataSchema = z.object({
  education: educationSchema.optional(),
  experience: z.array(experienceSchema).max(50).optional(),
  projects: z.array(projectSchema).max(50).optional(),
  certifications: z.array(certificationSchema).max(50).optional(),
  achievements: z.array(z.object({
    id: z.string().min(1).max(80),
    title: short.refine((value) => value.length > 0, 'Achievement needs a title'),
    organization: short.optional(),
    date: z.string().trim().max(30).optional(),
    description: z.string().trim().max(2000).optional(),
  }).strict()).max(50).optional(),
  milestones: z.array(z.object({
    id: z.string().min(1).max(80),
    title: short.refine((value) => value.length > 0, 'Milestone needs a title'),
    description: z.string().trim().max(2000).optional(),
    completed: z.boolean(),
    completedAt: z.string().trim().max(30).optional(),
  }).strict()).max(100).optional(),
  preferences: z.object({
    workMode: z.array(short).max(10).optional(),
    locations: z.array(short).max(20).optional(),
    opportunityTypes: z.array(short).max(20).optional(),
  }).strict().optional(),
  interests: z.array(short).max(30).optional(),
  bio: z.string().trim().max(4000).optional(),
  experience_level: z.enum(['student', 'entry', 'junior', 'mid', 'senior', 'expert', 'lead']).optional(),
  domain: short.optional(),
  // Optional self-reported eligibility inputs. These are not verified credentials.
  nationality: short.optional(),
  residency: short.optional(),
  age: z.number().int().min(13).max(120).nullable().optional(),
  academic_level: short.optional(),
  funding_required: z.boolean().optional(),
}).strict();

const orgFocus = z.array(short).max(30);
const skills = z.array(z.string().trim().min(1).max(100)).max(100);
const goals = z.array(z.string().trim().min(1).max(120)).max(30);

export const profilePatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  role: z.string().trim().max(160).optional(),
  country: z.string().trim().max(120).optional(),
  skills: skills.optional(),
  goals: goals.optional(),
  metadata: passportMetadataSchema.optional(),
  onboarding_completed: z.literal(true).optional(),
  org_name: z.string().trim().min(1).max(160).optional(),
  org_website: optionalUrl.nullable().optional(),
  org_focus: orgFocus.optional(),
  org_skills: skills.optional(),
  org_geo: z.array(short).max(30).optional(),
  alert_opt_in: z.boolean().optional(),
  alert_threshold: z.number().int().min(0).max(100).optional(),
  is_passport_public: z.boolean().optional(),
}).strict();

export type ValidatedProfilePatch = z.infer<typeof profilePatchSchema>;

export function profileValidationMessage(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || 'profile'}: ${issue.message}`).slice(0, 4).join('; ');
}

export function mergeMetadata(
  current: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>
): Record<string, unknown> {
  return { ...(current ?? {}), ...patch };
}

export function profileForClient(row: Record<string, unknown>): Partial<CanonicalPassport> & Record<string, unknown> {
  const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : '',
    role: typeof row.role === 'string' ? row.role : '',
    country: typeof row.country === 'string' ? row.country : '',
    skills: Array.isArray(row.skills) ? row.skills.filter((v): v is string => typeof v === 'string') : [],
    goals: Array.isArray(row.goals) ? row.goals.filter((v): v is string => typeof v === 'string') : [],
    passport_id: typeof row.passport_id === 'string' ? row.passport_id : null,
    passport_share_slug: typeof row.passport_share_slug === 'string' ? row.passport_share_slug : null,
    is_passport_public: Boolean(row.is_passport_public),
    passport_issued_at: typeof row.passport_issued_at === 'string' ? row.passport_issued_at : null,
    onboarding_completed: Boolean(row.onboarding_completed),
    metadata,
    jurisdiction: typeof row.jurisdiction === 'string' ? row.jurisdiction : null,
    isAdmin: Boolean(row.is_admin),
    account_type: row.account_type === 'organization' || row.account_type === 'investor' ? row.account_type : 'individual',
    org_name: typeof row.org_name === 'string' ? row.org_name : null,
    org_website: typeof row.org_website === 'string' ? row.org_website : null,
    org_focus: Array.isArray(row.org_focus) ? row.org_focus.filter((v): v is string => typeof v === 'string') : [],
    org_skills: Array.isArray(row.org_skills) ? row.org_skills.filter((v): v is string => typeof v === 'string') : [],
    org_geo: Array.isArray(row.org_geo) ? row.org_geo.filter((v): v is string => typeof v === 'string') : [],
    alert_opt_in: Boolean(row.alert_opt_in),
    alert_threshold: typeof row.alert_threshold === 'number' ? row.alert_threshold : 70,
  };
}
