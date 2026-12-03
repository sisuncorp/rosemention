import type { NewCoupangOrderItem } from '@/db/schema';

const str = (v: unknown) => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v !== '' && v !== 'null' && v !== 'undefined' ? v : null;
};
/** Numbers may arrive as numbers or numeric strings; anything else is 0. */
const num = (v: unknown) => {
  const x = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : 0;
};
/** Coupang timestamps are KST without an offset ("2026-11-02T13:05:22"). */
export function parseKst(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s}+09:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** KST calendar day (YYYY-MM-DD) of an instant. */
export const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null;

/**
 * Revenue definition (documented once, used everywhere):
 *  - item revenue = max(orderPrice - discountPrice, 0), or 0 when the item is canceled;
 *  - the sheet's shippingPrice is counted once per shipment box: it is stored on the FIRST item row of the box only
 *    (0 on the others), so `sum(revenue + shipping_price)` is correct without de-duplication;
 *  - orders = distinct orderId.
 * Whitelist mapping: orderer / receiver / address / phone fields are never read.
 */
export function mapOrderSheet(sheet: unknown): NewCoupangOrderItem[] {
  if (!isRec(sheet)) return [];
  const boxId = str(sheet.shipmentBoxId);
  const orderId = str(sheet.orderId);
  if (!boxId || !orderId) return [];
  const orderedAt = parseKst(sheet.orderedAt);
  const paidAt = parseKst(sheet.paidAt);
  const status = str(sheet.status);
  const shipping = num(sheet.shippingPrice);
  const syncedAt = new Date();
  const out: NewCoupangOrderItem[] = [];
  for (const raw of Array.isArray(sheet.orderItems) ? sheet.orderItems : []) {
    if (!isRec(raw)) continue;
    const vendorItemId = str(raw.vendorItemId);
    if (!vendorItemId) continue;
    const canceled = raw.canceled === true || raw.canceled === 'true';
    const orderPrice = num(raw.orderPrice);
    const discountPrice = num(raw.discountPrice);
    out.push({
      id: `${boxId}:${vendorItemId}`,
      orderId,
      shipmentBoxId: boxId,
      vendorItemId,
      orderedAt,
      paidAt,
      status,
      sellerProductId: str(raw.sellerProductId),
      productName: str(raw.sellerProductName) ?? str(raw.vendorItemName),
      quantity: num(raw.shippingCount),
      salesPrice: String(num(raw.salesPrice)),
      orderPrice: String(orderPrice),
      discountPrice: String(discountPrice),
      revenue: String(canceled ? 0 : Math.max(0, orderPrice - discountPrice)),
      shippingPrice: String(out.length === 0 ? shipping : 0),
      canceled,
      syncedAt,
    });
  }
  return out;
}
