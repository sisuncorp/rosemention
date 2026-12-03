import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { VENDOR_INFLOW_PREFIX, VENDOR_NAME_PATTERN } from '@/lib/naver/vendor';
import { getSmartstoreDaily } from './dashboard';
import { inRange, type DateRange } from './range';
import { rows } from './util';

export type VendorReason = '협업상품' | '쇼핑커넥트' | '협업상품+쇼핑커넥트';
export type InflowCount = { path: string; orders: number };
export type VendorBreakdownRow = {
  key: string;
  vendor: boolean;
  reason: VendorReason | null;
  productName: string;
  /** Top 3 inflow paths by distinct orders. */
  inflows: InflowCount[];
  orders: number;
  quantity: number;
  /** Product payment amount only (delivery fee is in the group totals). */
  revenue: number;
};
export type VendorGroupTotals = {
  orders: number;
  quantity: number;
  /** Sum of row revenues. */
  productRevenue: number;
  /** Delivery fee counted once per package, as the dashboard KPI does (vendor = total - excl). */
  deliveryFee: number;
  /** productRevenue + deliveryFee: equals the KPI figure for this group. */
  revenue: number;
};
export type VendorBreakdown = {
  vendor: VendorBreakdownRow[];
  nonVendor: VendorBreakdownRow[];
  totals: {
    vendor: VendorGroupTotals;
    nonVendor: VendorGroupTotals;
    /** Same as dashboard ssSplit.total (총매출 incl. delivery fees). */
    all: VendorGroupTotals;
  };
};

const n = (v: unknown) => Number(v ?? 0);
const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
const NO_NAME = '(상품명 없음)';
const NO_INFLOW = '미확인';

/**
 * Smartstore orders paid in range, split by the single vendor rule (lib/naver/vendor) and grouped by
 * product, so the reasons behind the dashboard's 벤더 / 벤더 제외 figures can be inspected.
 * Revenue uses the dashboard definition (payment_amount, cancellations not deducted, delivery fee once
 * per package); totals reuse getSmartstoreDaily so they reconcile with the KPI exactly.
 */
export async function getVendorBreakdown(db: Db, r: DateRange): Promise<VendorBreakdown> {
  const [lines, totalDaily, exclDaily] = await Promise.all([
    rows<Record<string, unknown>>(
      db,
      sql`select order_id, product_name, inflow_path, quantity, payment_amount::float8 as amount,
          coalesce(btrim(product_name) ~ ${VENDOR_NAME_PATTERN}, false) as by_name,
          coalesce(btrim(inflow_path) like ${VENDOR_INFLOW_PREFIX + '%'}, false) as by_inflow
        from smartstore_product_orders where ${inRange('payment_date', r)}`,
    ),
    getSmartstoreDaily(db, r),
    getSmartstoreDaily(db, r, 'exclude'),
  ]);

  type Acc = VendorBreakdownRow & { orderSet: Set<string>; byInflow: Map<string, Set<string>> };
  const groups = new Map<string, Acc>();
  const groupOrders = { vendor: new Set<string>(), nonVendor: new Set<string>() };
  const qty = { vendor: 0, nonVendor: 0 };
  for (const d of lines) {
    const byName = d.by_name === true;
    const byInflow = d.by_inflow === true;
    const vendor = byName || byInflow;
    const reason: VendorReason | null = !vendor ? null : byName && byInflow ? '협업상품+쇼핑커넥트' : byName ? '협업상품' : '쇼핑커넥트';
    const productName = typeof d.product_name === 'string' && d.product_name.trim() ? clean(d.product_name) : NO_NAME;
    const key = `${vendor ? 'v' : 'n'}|${reason ?? ''}|${productName}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, vendor, reason, productName, inflows: [], orders: 0, quantity: 0, revenue: 0, orderSet: new Set(), byInflow: new Map() }));
    const orderId = String(d.order_id);
    const inflow = typeof d.inflow_path === 'string' && d.inflow_path.trim() ? d.inflow_path.trim() : NO_INFLOW;
    g.orderSet.add(orderId);
    let s = g.byInflow.get(inflow);
    if (!s) g.byInflow.set(inflow, (s = new Set()));
    s.add(orderId);
    g.quantity += n(d.quantity);
    g.revenue += n(d.amount);
    const side = vendor ? 'vendor' : 'nonVendor';
    groupOrders[side].add(orderId);
    qty[side] += n(d.quantity);
  }

  const vendorRows: VendorBreakdownRow[] = [];
  const nonVendorRows: VendorBreakdownRow[] = [];
  for (const g of groups.values()) {
    const inflows = [...g.byInflow].map(([path, set]) => ({ path, orders: set.size })).sort((a, b) => b.orders - a.orders || a.path.localeCompare(b.path, 'ko')).slice(0, 3);
    const row: VendorBreakdownRow = { key: g.key, vendor: g.vendor, reason: g.reason, productName: g.productName, inflows, orders: g.orderSet.size, quantity: g.quantity, revenue: g.revenue };
    (g.vendor ? vendorRows : nonVendorRows).push(row);
  }
  const byRevenue = (a: VendorBreakdownRow, b: VendorBreakdownRow) => b.revenue - a.revenue || b.orders - a.orders || a.productName.localeCompare(b.productName, 'ko');
  vendorRows.sort(byRevenue);
  nonVendorRows.sort(byRevenue);

  const sum = (m: Map<string, { orders: number; revenue: number }>) => {
    let orders = 0;
    let revenue = 0;
    for (const v of m.values()) {
      orders += v.orders;
      revenue += v.revenue;
    }
    return { orders, revenue };
  };
  const total = sum(totalDaily);
  const excl = sum(exclDaily);
  const productSum = (list: VendorBreakdownRow[]) => list.reduce((a, x) => a + x.revenue, 0);
  const vProduct = productSum(vendorRows);
  const nProduct = productSum(nonVendorRows);
  const nonVendor: VendorGroupTotals = {
    orders: groupOrders.nonVendor.size,
    quantity: qty.nonVendor,
    productRevenue: nProduct,
    deliveryFee: excl.revenue - nProduct,
    revenue: excl.revenue,
  };
  const vendorRevenue = total.revenue - excl.revenue;
  const vendor: VendorGroupTotals = {
    orders: groupOrders.vendor.size,
    quantity: qty.vendor,
    productRevenue: vProduct,
    deliveryFee: vendorRevenue - vProduct,
    revenue: vendorRevenue,
  };
  const all: VendorGroupTotals = {
    orders: total.orders,
    quantity: qty.vendor + qty.nonVendor,
    productRevenue: vProduct + nProduct,
    deliveryFee: total.revenue - vProduct - nProduct,
    revenue: total.revenue,
  };
  return { vendor: vendorRows, nonVendor: nonVendorRows, totals: { vendor, nonVendor, all } };
}
