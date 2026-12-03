import type { NewCafe24Order } from '@/db/schema';

export type Easypay = 'kakaopay' | 'naverpay';

const KAKAO = /카카오\s*페이|kakao\s*pay|kakaopay/i;
const NAVER = /네이버\s*페이|naver\s*pay|naverpay|npay|ncheckout/i;

/** Easy-pay brand from the order's payment descriptors (payment names, PG names, market). */
export function classifyEasypay(parts: Array<string | null | undefined>): Easypay | null {
  const text = parts.filter(Boolean).join(' ');
  if (KAKAO.test(text)) return 'kakaopay';
  if (NAVER.test(text)) return 'naverpay';
  return null;
}

const list = (v: unknown) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x).join(',') || null : typeof v === 'string' && v ? v : null;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const date = (v: unknown) => {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

const yes = (v: unknown) => v === 'T' || v === true || v === 'Y';

/** Auto-payment (정기결제/정기배송) order flag; Cafe24 marks these with `subscription: "T"`. */
export function isSubscriptionOrder(o: Record<string, unknown>): boolean {
  return yes(o.subscription) || yes(o.is_subscription) || yes(o.regular_delivery);
}

/** Whitelist mapping of a Cafe24 `/admin/orders` element; buyer/receiver fields are dropped. */
export function mapCafe24Order(o: Record<string, unknown>): NewCafe24Order | null {
  const orderId = str(o.order_id);
  if (!orderId) return null;
  const actual = (o.actual_order_amount ?? {}) as Record<string, unknown>;
  const paymentMethods = list(o.payment_method);
  const paymentMethodNames = list(o.payment_method_name);
  const easypayName = str(o.easypay_name);
  const marketId = str(o.market_id) ?? str(o.order_place_id);
  return {
    orderId,
    orderDate: date(o.order_date),
    paymentDate: date(o.payment_date),
    paymentAmount: String(num(o.payment_amount ?? actual.payment_amount ?? actual.order_price_amount)),
    paid: o.paid === 'T' || o.paid === true,
    canceled: o.canceled === 'T' || o.canceled === true,
    paymentMethods,
    paymentMethodNames,
    easypayName,
    marketId,
    subscription: isSubscriptionOrder(o),
    easypay: classifyEasypay([easypayName, paymentMethodNames, list(o.payment_gateway_names), str(o.order_place_name), marketId]),
    syncedAt: new Date(),
  };
}
