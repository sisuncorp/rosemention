import { addDays, isDateStr } from '@/lib/queries/range';
import { squash, REQUIRED_HEADERS } from './display-csv-decode';

export { decodeCsvBytes, type DecoderFactory } from './display-csv-decode';

/** Parser for the Naver GFA (성과형 디스플레이 / ADVoost) daily report CSV. Pure: no DB, no I/O. */

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_UPLOAD_ROWS = 5000;
export const MAX_STR = 200;

export type DisplayAdRow = {
  date: string;
  campaignId: string;
  campaignName: string;
  objective: string | null;
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  purchases: number;
  cartAdds: number;
  convRevenue: number;
  purchaseRevenue: number;
};

export type ParseError = { line: number; message: string };
export type ParseResult =
  | { ok: true; rows: DisplayAdRow[]; errors: ParseError[] }
  | { ok: false; error: string };

// ---- RFC 4180 -----------------------------------------------------------------------------------

export type CsvRecord = { line: number; cells: string[] };

/** Handles BOM, CRLF/LF/CR, quoted fields with commas, newlines and "" escapes. Blank lines are skipped. */
export function parseCsv(input: string): CsvRecord[] {
  const text = input.replace(/^\uFEFF/, '');
  const out: CsvRecord[] = [];
  let cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  let line = 1;
  let startLine = 1;
  let touched = false; // anything seen on this record

  const endCell = () => {
    cells.push(cur);
    cur = '';
  };
  const endRecord = () => {
    endCell();
    if (touched && !(cells.length === 1 && cells[0].trim() === '')) out.push({ line: startLine, cells });
    cells = [];
    touched = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === '\n') line++;
        cur += ch;
      }
      continue;
    }
    if (ch === '"' && cur === '') {
      inQuotes = true;
      touched = true;
    } else if (ch === ',') {
      touched = true;
      endCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      startLine = line;
    } else {
      touched = true;
      cur += ch;
    }
  }
  if (touched || cur !== '' || cells.length) endRecord();
  return out;
}

// ---- value parsing ------------------------------------------------------------------------------

/** '', '-' => 0; strips thousands separators and spaces. Returns null when not a non-negative finite number. */
export function parseNumber(raw: string | undefined): number | null {
  const s = (raw ?? '').replace(/[\s,\u00a0]/g, '');
  if (s === '' || s === '-') return 0;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 'YYYY.MM.DD.' (also 'YYYY.MM.DD', 'YYYY-MM-DD', 'YYYY/MM/DD') => 'YYYY-MM-DD' or null. */
export function parseKrDate(raw: string | undefined): string | null {
  const m = (raw ?? '').trim().match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})\.?$/);
  if (!m) return null;
  const s = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isDateStr(s) ? s : null;
}

const clip = (s: string) => s.trim().slice(0, MAX_STR);

const INT_MAX = 2_000_000_000;
const MONEY_MAX = 99_999_999_999;

type Field = { key: keyof DisplayAdRow; header: string; kind: 'int' | 'money' | 'dec' };
const NUM_FIELDS: Field[] = [
  { key: 'cost', header: '총비용', kind: 'money' },
  { key: 'impressions', header: '노출수', kind: 'int' },
  { key: 'clicks', header: '클릭수', kind: 'int' },
  { key: 'conversions', header: '총전환수', kind: 'dec' },
  { key: 'purchases', header: '구매완료수', kind: 'int' },
  { key: 'cartAdds', header: '장바구니담기수', kind: 'int' },
  { key: 'convRevenue', header: '총전환매출액', kind: 'money' },
  { key: 'purchaseRevenue', header: '구매완료전환매출액', kind: 'money' },
];

/** Validate and normalize one numeric value for a field; returns an error message or the value. */
export function checkNumber(n: number | null, f: Pick<Field, 'kind'>, label: string): { value: number } | { error: string } {
  if (n === null) return { error: `${label}: 숫자가 아닙니다.` };
  if (f.kind === 'int') {
    if (n > INT_MAX) return { error: `${label}: 값이 너무 큽니다.` };
    return { value: Math.round(n) };
  }
  if (f.kind === 'money' && n > MONEY_MAX) return { error: `${label}: 값이 너무 큽니다.` };
  if (f.kind === 'dec' && n > 9_999_999_999) return { error: `${label}: 값이 너무 큽니다.` };
  return { value: Math.round(n * 100) / 100 };
}

/** Latest allowed report date: today (KST) + 1 day tolerance. */
export const maxReportDate = (today: string) => addDays(today, 1);

export function parseDisplayCsv(text: string, today: string): ParseResult {
  if (text.length > MAX_UPLOAD_BYTES) return { ok: false, error: '파일이 너무 큽니다(최대 2MB).' };
  const records = parseCsv(text);
  if (!records.length) return { ok: false, error: '비어 있는 파일입니다.' };

  const header = records[0].cells.map(squash);
  const idx = (name: string) => header.indexOf(name);
  const missing = REQUIRED_HEADERS.filter((r) => idx(r) < 0);
  if (missing.length) {
    return { ok: false, error: `필수 열이 없습니다: ${missing.join(', ')}. GFA 보고서 CSV인지 확인해 주세요.` };
  }
  const dataRecords = records.slice(1);
  if (!dataRecords.length) return { ok: false, error: '데이터 행이 없습니다.' };
  if (dataRecords.length > MAX_UPLOAD_ROWS) {
    return { ok: false, error: `행이 너무 많습니다(최대 ${MAX_UPLOAD_ROWS.toLocaleString('ko-KR')}행, 현재 ${dataRecords.length.toLocaleString('ko-KR')}행).` };
  }

  const cName = idx('캠페인이름');
  const cId = idx('캠페인ID');
  const cDate = idx('기간');
  const cObj = idx('캠페인목적');
  const limit = maxReportDate(today);
  const rows: DisplayAdRow[] = [];
  const errors: ParseError[] = [];
  const seen = new Set<string>();

  for (const rec of dataRecords) {
    const err = (message: string) => errors.push({ line: rec.line, message });
    const cell = (i: number) => (i >= 0 ? (rec.cells[i] ?? '') : '');
    const name = clip(cell(cName));
    const id = clip(cell(cId));
    if (!name) {
      err('캠페인 이름이 비어 있습니다.');
      continue;
    }
    if (!id) {
      err('캠페인 ID가 비어 있습니다.');
      continue;
    }
    const date = parseKrDate(cell(cDate));
    if (!date) {
      err(`기간을 읽을 수 없습니다: "${clip(cell(cDate))}" (예: 2026.11.02.)`);
      continue;
    }
    if (date > limit) {
      err(`미래 날짜입니다: ${date}`);
      continue;
    }
    const row: DisplayAdRow = {
      date,
      campaignId: id,
      campaignName: name,
      objective: clip(cell(cObj)) || null,
      impressions: 0,
      clicks: 0,
      cost: 0,
      conversions: 0,
      purchases: 0,
      cartAdds: 0,
      convRevenue: 0,
      purchaseRevenue: 0,
    };
    let bad = false;
    for (const f of NUM_FIELDS) {
      const col = idx(f.header);
      if (col < 0) continue;
      const label = records[0].cells[col].trim();
      const res = checkNumber(parseNumber(rec.cells[col]), f, label);
      if ('error' in res) {
        err(res.error);
        bad = true;
        break;
      }
      (row[f.key] as number) = res.value;
    }
    if (bad) continue;
    const key = `${row.date}|${row.campaignId}`;
    if (seen.has(key)) {
      err(`같은 날짜·캠페인 ID가 중복됩니다: ${row.date} / ${row.campaignId}`);
      continue;
    }
    seen.add(key);
    rows.push(row);
  }
  return { ok: true, rows, errors };
}
