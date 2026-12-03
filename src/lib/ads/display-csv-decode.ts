/** Byte decoding for GFA report CSVs. Kept dependency-free so the browser bundle stays small. */

export const REQUIRED_HEADERS = ['캠페인이름', '캠페인ID', '기간', '총비용', '노출수', '클릭수'];

export const squash = (s: string) => s.replace(/^\uFEFF/, '').replace(/[\s\u00a0]+/g, '');

function headerLooksValid(text: string): boolean {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/, 1)[0] ?? '';
  const cols = firstLine.split(',').map(squash);
  return REQUIRED_HEADERS.every((r) => cols.includes(r));
}

export type DecoderFactory = (label: string) => { decode(input: Uint8Array): string };

/**
 * UTF-8 first; if the result has replacement chars or the header is not recognised, retry as
 * EUC-KR/CP949 (Excel "CSV" re-save) and use it when it fixes the header.
 */
export function decodeCsvBytes(bytes: Uint8Array, make: DecoderFactory = (l) => new TextDecoder(l)): string {
  const utf8 = make('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD') && headerLooksValid(utf8)) return utf8;
  try {
    const kr = make('euc-kr').decode(bytes);
    if (headerLooksValid(kr)) return kr;
  } catch {
    /* unsupported label: keep utf-8 */
  }
  return utf8;
}

