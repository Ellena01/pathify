import type { Opportunity, OpportunityRequirements } from './opportunities';

export type RequirementStatus = 'satisfied' | 'not_met' | 'missing' | 'unverified';
export interface RequirementCheck {
  key: string;
  label: string;
  status: RequirementStatus;
  detail: string;
  mandatory: boolean;
}
export interface EligibilitySubject {
  skills: string[];
  country: string | null;
  nationality: string | null;
  residency: string | null;
  age: number | null;
  educationLevel: string | null;
  fieldOfStudy: string | null;
  academicLevel: string | null;
  yearsExperience: number | null;
  fundingRequired: boolean | null;
}
export interface EligibilityAssessment {
  checks: RequirementCheck[];
  summary: { satisfied: number; notMet: number; missing: number; unverified: number };
  decision: 'stated_requirements_met' | 'requirements_not_met' | 'needs_verification';
  eligibilityVerified: false;
  guidance: string;
}

const normalized = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const includes = (list: string[] | undefined, value: string | null | undefined) => Boolean(list?.some((item) => normalized(item) === normalized(value)));
const present = (list: string[] | undefined) => Array.isArray(list) && list.length > 0;

export function assessRequirements(opportunity: Pick<Opportunity, 'requirements' | 'deadline'>, subject: EligibilitySubject, now = new Date()): EligibilityAssessment {
  const requirements: OpportunityRequirements = opportunity.requirements ?? {};
  const checks: RequirementCheck[] = [];
  const unknown = (key: string, label: string, detail = 'The source does not state this requirement. Confirm it on the original application page.') => checks.push({ key, label, status: 'unverified', detail, mandatory: true });

  if (opportunity.deadline) {
    const expired = opportunity.deadline < now.toISOString().slice(0, 10);
    checks.push({ key: 'deadline', label: 'Application deadline', status: expired ? 'not_met' : 'satisfied', detail: expired ? `The stated deadline ${opportunity.deadline} has passed.` : `The stated deadline ${opportunity.deadline} has not passed. Confirm time zone and current status at the source.`, mandatory: true });
  } else unknown('deadline', 'Application deadline', 'No deadline is stored. Confirm the closing date on the original source before applying.');

  if (present(requirements.educationLevels)) {
    checks.push(!subject.educationLevel
      ? { key: 'education', label: 'Education level', status: 'missing', detail: `Source requires: ${requirements.educationLevels!.join(', ')}. Add your education level to your profile.`, mandatory: true }
      : includes(requirements.educationLevels, subject.educationLevel)
        ? { key: 'education', label: 'Education level', status: 'satisfied', detail: `Your declared level (${subject.educationLevel}) matches the stated requirement.`, mandatory: true }
        : { key: 'education', label: 'Education level', status: 'not_met', detail: `Your declared level (${subject.educationLevel}) does not match: ${requirements.educationLevels!.join(', ')}.`, mandatory: true });
  } else unknown('education', 'Education level');

  if (present(requirements.fieldsOfStudy)) {
    checks.push(!subject.fieldOfStudy
      ? { key: 'field', label: 'Field of study', status: 'missing', detail: `Source lists: ${requirements.fieldsOfStudy!.join(', ')}. Add your field of study.`, mandatory: true }
      : includes(requirements.fieldsOfStudy, subject.fieldOfStudy)
        ? { key: 'field', label: 'Field of study', status: 'satisfied', detail: `Your declared field (${subject.fieldOfStudy}) is listed.`, mandatory: true }
        : { key: 'field', label: 'Field of study', status: 'not_met', detail: `Your declared field (${subject.fieldOfStudy}) is not listed. Confirm equivalent fields with the provider.`, mandatory: true });
  } else unknown('field', 'Field of study');

  if (present(requirements.nationalities)) {
    checks.push(!subject.nationality
      ? { key: 'nationality', label: 'Nationality', status: 'missing', detail: `Source lists: ${requirements.nationalities!.join(', ')}. Add your nationality to your profile.`, mandatory: true }
      : includes(requirements.nationalities, subject.nationality)
        ? { key: 'nationality', label: 'Nationality', status: 'satisfied', detail: `Your declared nationality (${subject.nationality}) is listed.`, mandatory: true }
        : { key: 'nationality', label: 'Nationality', status: 'not_met', detail: `Your declared nationality (${subject.nationality}) is not listed: ${requirements.nationalities!.join(', ')}.`, mandatory: true });
  } else unknown('nationality', 'Nationality');

  if (present(requirements.residency)) {
    const residence = subject.residency || subject.country;
    checks.push(!residence
      ? { key: 'residency', label: 'Residency', status: 'missing', detail: `Source lists: ${requirements.residency!.join(', ')}. Add your country or residency.`, mandatory: true }
      : includes(requirements.residency, residence)
        ? { key: 'residency', label: 'Residency', status: 'satisfied', detail: `Your declared residence (${residence}) is listed.`, mandatory: true }
        : { key: 'residency', label: 'Residency', status: 'not_met', detail: `Your declared residence (${residence}) is not listed: ${requirements.residency!.join(', ')}.`, mandatory: true });
  } else unknown('residency', 'Residency');

  if (typeof requirements.minimumAge === 'number' || typeof requirements.maximumAge === 'number') {
    if (subject.age === null) checks.push({ key: 'age', label: 'Age', status: 'missing', detail: `Source states an age range of ${requirements.minimumAge ?? 'no minimum'}–${requirements.maximumAge ?? 'no maximum'}. Add your age if you are comfortable doing so.`, mandatory: true });
    else {
      const meetsMin = typeof requirements.minimumAge !== 'number' || subject.age >= requirements.minimumAge;
      const meetsMax = typeof requirements.maximumAge !== 'number' || subject.age <= requirements.maximumAge;
      checks.push({ key: 'age', label: 'Age', status: meetsMin && meetsMax ? 'satisfied' : 'not_met', detail: `Your declared age is ${subject.age}; the source range is ${requirements.minimumAge ?? 'no minimum'}–${requirements.maximumAge ?? 'no maximum'}.`, mandatory: true });
    }
  } else unknown('age', 'Age requirement');

  if (typeof requirements.minimumExperienceYears === 'number') {
    checks.push(subject.yearsExperience === null
      ? { key: 'experience', label: 'Experience', status: 'missing', detail: `Source requests ${requirements.minimumExperienceYears} years. Add experience history or a seniority level.`, mandatory: true }
      : { key: 'experience', label: 'Experience', status: subject.yearsExperience >= requirements.minimumExperienceYears ? 'satisfied' : 'not_met', detail: `Your profile indicates ${subject.yearsExperience} years; the source requests ${requirements.minimumExperienceYears}. Self-reported experience is not independently verified.`, mandatory: true });
  } else unknown('experience', 'Minimum experience');

  if (typeof requirements.minimumGpa === 'number') {
    checks.push({ key: 'gpa', label: 'Academic minimum', status: 'missing', detail: `Source states a minimum GPA of ${requirements.minimumGpa}. GPA is not yet stored on your profile and must be checked at the source.`, mandatory: true });
  } else if (present(requirements.academicLevels)) {
    checks.push(!subject.academicLevel
      ? { key: 'academic', label: 'Academic level', status: 'missing', detail: `Source lists: ${requirements.academicLevels!.join(', ')}. Add your current academic level.`, mandatory: true }
      : includes(requirements.academicLevels, subject.academicLevel)
        ? { key: 'academic', label: 'Academic level', status: 'satisfied', detail: `Your declared academic level (${subject.academicLevel}) is listed.`, mandatory: true }
        : { key: 'academic', label: 'Academic level', status: 'not_met', detail: `Your declared academic level (${subject.academicLevel}) is not listed.`, mandatory: true });
  } else unknown('academic', 'Academic requirement');

  if (present(requirements.fundingCoverage)) {
    checks.push({ key: 'funding', label: 'Funding coverage', status: subject.fundingRequired === null ? 'missing' : 'satisfied', detail: subject.fundingRequired === null ? `Source states coverage for: ${requirements.fundingCoverage!.join(', ')}. Add whether you require funding to assess relevance.` : `Source states coverage for: ${requirements.fundingCoverage!.join(', ')}. Coverage details are source-stated and must be confirmed with the provider.`, mandatory: false });
  } else unknown('funding', 'Funding or compensation', 'The source does not state funding or compensation coverage. Confirm costs, stipend, salary and exclusions at the source.');

  const summary = {
    satisfied: checks.filter((check) => check.status === 'satisfied').length,
    notMet: checks.filter((check) => check.status === 'not_met').length,
    missing: checks.filter((check) => check.status === 'missing').length,
    unverified: checks.filter((check) => check.status === 'unverified').length,
  };
  const decision = summary.notMet > 0 ? 'requirements_not_met' : summary.missing === 0 && summary.unverified === 0 ? 'stated_requirements_met' : 'needs_verification';
  return {
    checks, summary, decision, eligibilityVerified: false,
    guidance: decision === 'requirements_not_met' ? 'At least one stated requirement is not met. Review the original source for exceptions before spending time on an application.' : 'This assessment uses stored source statements and your self-reported profile. It is not an eligibility guarantee. Confirm every requirement on the original application page.',
  };
}
