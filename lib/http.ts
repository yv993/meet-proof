import { NextResponse } from 'next/server';

// Errors as RFC 9457 problem+json (file 17): one shape for every API error.
export function problem(status: number, title: string, detail?: string) {
  return NextResponse.json(
    { type: 'about:blank', title, status, ...(detail ? { detail } : {}) },
    { status, headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' } },
  );
}
