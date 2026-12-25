import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, type TestDatabase } from './database-harness';

const PERSON = '11111111-1111-4111-8111-111111111111';
const PERSON_2 = '22222222-2222-4222-8222-222222222222';
const ORG = '33333333-3333-4333-8333-333333333333';
let harness: TestDatabase;
let connectionId: string;

before(async () => {
  harness = await createTestDatabase();
  await harness.createUser(PERSON, 'person@example.test', { name: 'Amina Talent', country: 'Nigeria', account_type: 'individual' });
  await harness.createUser(PERSON_2, 'other@example.test', { name: 'Private Person', country: 'Kenya', account_type: 'individual' });
  await harness.createUser(ORG, 'org@example.test', { name: 'Example Foundation', country: 'Ghana', account_type: 'organization', org_name: 'Example Foundation' });
  await harness.db.exec(`
    update public.user_profiles set role='Engineer', skills=array['TypeScript'], goals=array['Remote Job'], onboarding_completed=true where id='${PERSON}';
    update public.user_profiles set role='Engineer', skills=array['Python'], goals=array['Fellowship'], onboarding_completed=true where id='${PERSON_2}';
    update public.user_profiles set role='Hiring organization', org_focus=array['Technology'], org_skills=array['TypeScript'], org_geo=array['Africa'], onboarding_completed=true where id='${ORG}';
  `);
});

after(async () => { await harness?.close(); });

test('full migration chain runs and registry links are not opportunity listings', async () => {
  const result = await harness.query(`select count(*)::int as total, count(*) filter (where record_kind='source_portal' and is_active=false)::int as portals from public.opportunities_cache`);
  assert.ok(Number(result.rows[0].total) >= 38);
  assert.equal(result.rows[0].total, result.rows[0].portals);
});

test('individual passports are issued and organization accounts do not receive one', async () => {
  const result = await harness.query('select id, passport_id, account_type from public.user_profiles order by id');
  const rows = result.rows as Array<{ id: string; passport_id: string | null; account_type: string }>;
  assert.match(rows.find((r) => r.id === PERSON)!.passport_id!, /^PYF-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[0-9A-Z*]$/);
  assert.match(rows.find((r) => r.id === PERSON_2)!.passport_id!, /^PYF-/);
  assert.equal(rows.find((r) => r.id === ORG)!.passport_id, null);
});

test('signup metadata cannot create an administrator', async () => {
  const attacker = '44444444-4444-4444-8444-444444444444';
  await harness.createUser(attacker, 'attacker@example.test', { name: 'Attacker', account_type: 'individual', is_admin: true });
  const result = await harness.query('select is_admin from public.user_profiles where id=$1', [attacker]);
  assert.equal(result.rows[0].is_admin, false);
});

test('users can edit allowed profile fields but cannot escalate or overwrite database-owned fields', async () => {
  await harness.asUser(PERSON, async () => {
    await harness.query(`update public.user_profiles set name='Amina Updated', role='Senior Engineer' where id=$1`, [PERSON]);
    const own = await harness.query('select name from public.user_profiles where id=$1', [PERSON]);
    assert.equal(own.rows[0].name, 'Amina Updated');
  });
  await assert.rejects(() => harness.asUser(PERSON, () => harness.query('update public.user_profiles set is_admin=true where id=$1', [PERSON])), /permission denied|protected profile/i);
  await assert.rejects(() => harness.asUser(PERSON, () => harness.query(`update public.user_profiles set account_type='organization' where id=$1`, [PERSON])), /permission denied|protected profile/i);
  await assert.rejects(() => harness.asUser(PERSON, () => harness.query(`update public.user_profiles set passport_id='PYF-AAAAA-A' where id=$1`, [PERSON])), /permission denied|passport/i);
  const crossUserUpdate = await harness.asUser(PERSON, () => harness.query(`update public.user_profiles set name='Stolen' where id=$1`, [PERSON_2]));
  assert.equal(crossUserUpdate.affectedRows, 0);
  const unchanged = await harness.query('select name from public.user_profiles where id=$1', [PERSON_2]);
  assert.equal(unchanged.rows[0].name, 'Private Person');
});

test('RLS hides other profiles and saved applications', async () => {
  await harness.asUser(PERSON, async () => {
    await harness.query(`insert into public.saved_jobs(user_id, job_url, job_data, stage) values ($1, 'https://example.test/job', '{"title":"Own"}', 'applied')`, [PERSON]);
    const profiles = await harness.query('select id from public.user_profiles');
    assert.equal(profiles.rows.length, 1);
    assert.equal(profiles.rows[0].id, PERSON);
  });
  await harness.asUser(PERSON_2, async () => {
    const jobs = await harness.query('select id from public.saved_jobs');
    assert.equal(jobs.rows.length, 0);
    await assert.rejects(() => harness.query(`insert into public.saved_jobs(user_id, job_url) values ($1, 'https://example.test/forged')`, [PERSON]), /row-level security/i);
  });
});

test('application stages record real events and applied timestamps', async () => {
  await harness.asUser(PERSON, async () => {
    const job = await harness.query('select id, applied_at from public.saved_jobs');
    assert.ok(job.rows[0].applied_at);
    await harness.query(`update public.saved_jobs set stage='interviewing', notes=$2, progress=60, next_action=$3 where id=$1`, [job.rows[0].id, 'Prepare examples', 'Practice interview']);
    const updated = await harness.query('select stage, notes, progress, status_changed_at from public.saved_jobs where id=$1', [job.rows[0].id]);
    assert.deepEqual(updated.rows[0], { stage: 'interviewing', notes: 'Prepare examples', progress: 60, status_changed_at: updated.rows[0].status_changed_at });
    assert.ok(updated.rows[0].status_changed_at);
    const events = await harness.query('select from_stage, to_stage from public.application_events where saved_job_id=$1 order by created_at', [job.rows[0].id]);
    assert.equal(events.rows.length, 2);
    assert.equal(events.rows[1].to_stage, 'interviewing');
  });
});

test('only completed individual passports can be published and public reads are column limited', async () => {
  await assert.rejects(() => harness.asUser(ORG, () => harness.query('select * from public.set_own_passport_public(true)')), /individual|publishing/i);
  await harness.asUser(PERSON, async () => {
    const published = await harness.query('select * from public.set_own_passport_public(true)');
    assert.equal(published.rows[0].is_passport_public, true);
    assert.match(String(published.rows[0].passport_share_slug), /^[a-f0-9]{10}$/);
  });
  const privateSlug = await harness.query('select passport_share_slug from public.user_profiles where id=$1', [PERSON_2]);
  await harness.asAnon(async () => {
    const publicRows = await harness.query(`select passport_id, name, role, country, skills, goals, jurisdiction from public.get_public_passport($1)`, ['unknown']);
    assert.equal(publicRows.rows.length, 0);
    const hidden = await harness.query('select passport_id from public.get_public_passport($1)', [privateSlug.rows[0].passport_share_slug]);
    assert.equal(hidden.rows.length, 0);
    await assert.rejects(() => harness.query('select metadata from public.user_profiles'), /permission denied/i);
  });
});

test('connections enforce opposite universes, authoritative labels, immutable labels and pending-only transitions', async () => {
  await harness.asUser(ORG, async () => {
    const inserted = await harness.query(
      `insert into public.connections(requester_id, recipient_id, message, requester_label, recipient_label) values ($1,$2,'Hello','Forged Org','Forged Talent') returning id, requester_label, recipient_label`,
      [ORG, PERSON]
    );
    connectionId = inserted.rows[0].id as string;
    assert.equal(inserted.rows[0].requester_label, 'Example Foundation');
    assert.equal(inserted.rows[0].recipient_label, 'Amina Updated');
  });
  await harness.asUser(PERSON, async () => {
    await assert.rejects(() => harness.query(`update public.connections set recipient_label='Forged' where id=$1`, [connectionId]), /immutable/i);
    await harness.query(`update public.connections set status='accepted' where id=$1`, [connectionId]);
  });
  await harness.asUser(ORG, async () => {
    const removed = await harness.query(`delete from public.connections where id=$1`, [connectionId]);
    assert.equal(removed.affectedRows, 0);
  });
  await assert.rejects(() => harness.asUser(PERSON_2, () => harness.query(`insert into public.connections(requester_id, recipient_id) values ($1,$2)`, [PERSON_2, PERSON])), /can_request_connection|row-level security/i);
});

test('outreach requires an accepted connection and is visible only to its participants', async () => {
  await harness.asUser(ORG, async () => {
    await harness.query(`insert into public.outreach_messages(connection_id, sender_id, body) values ($1,$2,'Thanks for connecting')`, [connectionId, ORG]);
  });
  await harness.asUser(PERSON, async () => {
    const messages = await harness.query('select body from public.outreach_messages where connection_id=$1', [connectionId]);
    assert.equal(messages.rows.length, 1);
  });
  await harness.asUser(PERSON_2, async () => {
    const messages = await harness.query('select body from public.outreach_messages where connection_id=$1', [connectionId]);
    assert.equal(messages.rows.length, 0);
    await assert.rejects(() => harness.query(`insert into public.outreach_messages(connection_id, sender_id, body) values ($1,$2,'Injected')`, [connectionId, PERSON_2]), /row-level security/i);
  });
});

test('anonymous users cannot rewrite the opportunity catalog', async () => {
  await harness.asAnon(async () => {
    await assert.rejects(() => harness.query(`update public.opportunities_cache set verification_status='high' where source_platform='registry'`), /permission denied|row-level security/i);
  });
});

test('catalog migration supports unknown locations, source separation and dedupe fingerprints', async () => {
  await harness.query(`insert into public.opportunities_cache(application_url, source_url, title, organization, location, opportunity_type, record_kind, dedupe_fingerprint) values ('https://apply.example.test/1','https://source.example.test/1','Actual role','Actual Org',null,'fellowships','opportunity','fingerprint-1')`);
  const row = await harness.query(`select source_url, location, dedupe_fingerprint from public.opportunities_cache where application_url='https://apply.example.test/1'`);
  assert.deepEqual(row.rows[0], { source_url: 'https://source.example.test/1', location: null, dedupe_fingerprint: 'fingerprint-1' });
});

test('match persistence is self-only, bounded and requires active opportunities', async () => {
  await harness.query(`insert into public.opportunities_cache(application_url, title, organization, location, opportunity_type, record_kind, is_active) values ('https://active.example.test/1','Active role','Active Org','Nigeria','fellowships','opportunity',true)`);
  const payload = [{ opportunity_url: 'https://active.example.test/1', score: 88, matched_skills: ['Research'], skill_gap: [], breakdown: { skills: 60, location: 20, goals: 8, experience: 0 }, explanation: 'Alignment only', requirement_summary: { checks: [], decision: 'needs_verification', eligibilityVerified: false } }];
  await harness.asUser(PERSON, async () => {
    const saved = await harness.query('select public.replace_own_matches($1) as count', [JSON.stringify(payload)]);
    assert.equal(saved.rows[0].count, 1);
    const rows = await harness.query('select score, engine_version, requirement_summary from public.user_opportunity_matches');
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0].engine_version, 'requirements-v2');
    assert.equal((rows.rows[0].requirement_summary as Record<string, unknown>).eligibilityVerified, false);
  });
  await harness.asUser(PERSON_2, async () => {
    const rows = await harness.query('select * from public.user_opportunity_matches');
    assert.equal(rows.rows.length, 0);
  });
  await assert.rejects(() => harness.asUser(PERSON, () => harness.query('select public.replace_own_matches($1)', [JSON.stringify([{ ...payload[0], opportunity_url: 'https://missing.example.test/no' }])])), /not active/i);
});


test('auth readiness exposes only boolean prerequisites and is callable by anon', async () => {
  await harness.asAnon(async () => {
    const result = await harness.query('select public.auth_readiness() as readiness');
    const readiness = result.rows[0].readiness as Record<string, boolean>;
    assert.deepEqual(readiness, {
      profilesTable: true,
      signupTrigger: true,
      handleNewUserFunction: true,
      profilesRlsEnabled: true,
      selectPolicy: true,
      insertPolicy: true,
      updatePolicy: true,
      requiredProfileColumns: true,
    });
    assert.ok(Object.values(readiness).every((value) => typeof value === 'boolean'));
  });
});
