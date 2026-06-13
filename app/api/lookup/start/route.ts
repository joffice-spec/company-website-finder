import { NextRequest, NextResponse } from 'next/server';
import { startCustomLookup, CompanyInput } from '@/lib/custom-lookup';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const companies: CompanyInput[] = body.companies;

    if (!Array.isArray(companies) || companies.length === 0) {
      return NextResponse.json({ error: 'No companies provided.' }, { status: 400 });
    }

    startCustomLookup(companies).catch(console.error);
    return NextResponse.json({ ok: true, total: companies.length });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
