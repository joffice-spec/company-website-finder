import { NextResponse } from 'next/server';
import { getCustomLookupProgress } from '@/lib/custom-lookup';

export async function GET() {
  const progress = getCustomLookupProgress();
  return NextResponse.json({
    ...progress,
    searchMode: process.env.BRAVE_API_KEY
      ? 'brave'
      : process.env.GOOGLE_CSE_KEY && process.env.GOOGLE_CSE_ID
      ? 'google'
      : 'domain-guess',
  });
}

export async function POST() {
  return NextResponse.json(getCustomLookupProgress());
}
