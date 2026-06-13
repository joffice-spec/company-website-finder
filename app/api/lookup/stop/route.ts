import { NextResponse } from 'next/server';
import { stopCustomLookup } from '@/lib/custom-lookup';

export async function POST() {
  stopCustomLookup();
  return NextResponse.json({ ok: true });
}
