import { NextRequest, NextResponse } from 'next/server';
import { getCustomLookupProgress } from '@/lib/custom-lookup';
import * as XLSX from 'xlsx';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format') ?? 'xlsx';

  const { results } = getCustomLookupProgress();

  if (format === 'csv') {
    const escape = (v: string) => {
      const s = v ?? '';
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const lines = [
      'Sr No,Company Name,Location,Website',
      ...results.map((r, i) =>
        [i + 1, escape(r.name), escape(r.location), escape(r.website ?? '')].join(',')
      ),
    ];
    return new NextResponse(lines.join('\n'), {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="company_websites_${Date.now()}.csv"`,
      },
    });
  }

  // XLSX
  const ws = XLSX.utils.json_to_sheet(
    results.map((r, i) => ({
      'Sr No': i + 1,
      'Company Name': r.name,
      'Location': r.location || '',
      'Website': r.website || '',
    }))
  );

  // Hyperlinks on Website column (D = index 3)
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let row = range.s.r + 1; row <= range.e.r; row++) {
    const addr = XLSX.utils.encode_cell({ r: row, c: 3 });
    const cell = ws[addr];
    if (cell?.v && String(cell.v).startsWith('http')) {
      cell.l = { Target: String(cell.v), Tooltip: String(cell.v) };
    }
  }

  ws['!cols'] = [
    { wch: 6 },
    { wch: 50 },
    { wch: 28 },
    { wch: 42 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Company Websites');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="company_websites_${Date.now()}.xlsx"`,
    },
  });
}
