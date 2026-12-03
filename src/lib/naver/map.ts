import type { NewSmartstoreProductOrder } from '@/db/schema';

/** One element of product-orders/query `data` or of product-orders `contents[].content`. */
export type NaverProductOrderDetail = {
  order?: Record<string, unknown>;
  productOrder?: Record<string, unknown>;
};

const str = (v: unknown) => (typeof v === 'string' && v !== '' && v !== 'null' && v !== 'undefined' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const date = (v: unknown) => {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Whitelist mapping: only these fields are kept. Orderer/receiver names, phone numbers,
 * addresses, buyer ids and tracking numbers in the response are deliberately dropped.
 */
export function mapProductOrder(d: NaverProductOrderDetail, lastChangedAt?: Date | null): NewSmartstoreProductOrder | null {
  const o = d.order ?? {};
  const p = d.productOrder ?? {};
  const productOrderId = str(p.productOrderId);
  const orderId = str(o.orderId);
  if (!productOrderId || !orderId) return null;
  return {
    productOrderId,
    orderId,
    paymentDate: date(o.paymentDate),
    orderDate: date(o.orderDate),
    status: str(p.productOrderStatus),
    claimType: str(p.claimType),
    claimStatus: str(p.claimStatus),
    productId: str(p.productId),
    productName: str(p.productName),
    productClass: str(p.productClass),
    quantity: num(p.initialQuantity) || num(p.quantity),
    paymentAmount: String(num(p.initialPaymentAmount)),
    deliveryFee: String(Math.max(0, num(p.deliveryFeeAmount) - num(p.deliveryDiscountAmount))),
    packageNumber: str(p.packageNumber),
    remainPaymentAmount: String(num(p.remainPaymentAmount)),
    inflowPath: str(p.inflowPath),
    lastChangedAt: lastChangedAt ?? null,
    syncedAt: new Date(),
  };
}
