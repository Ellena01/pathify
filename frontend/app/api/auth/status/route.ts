import { NextResponse } from 'next/server';
import { getAuthReadiness } from '@/lib/auth/readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const report = await getAuthReadiness();
  return NextResponse.json(report, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
