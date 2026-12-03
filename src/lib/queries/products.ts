import { inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { productLinks } from '@/db/schema';
import { cafe24Group, groupById, smartstoreGroup, type ProductGroup } from '@/lib/products/catalog';
import { vendorFilterSql, type VendorMode } from '@/lib/naver/vendor';
import type { Store } from './dashboard';
import { inRange, type DateRange } from './range';
import { rows } from './util';

export type ProductPart = { views: number; addToCarts: number; orders: number; revenue: number; names: string[] };
/** One product line; same products on both stores are merged (see lib/products/catalog). */
export type ProductRow = {
  key: string;
  name: string;
  views: number;
  addToCarts: number;
  orders: number;
  revenue: number;
  cafe24: ProductPart | null;
  smartstore: ProductPart | null;
};

const n = (v: unknown) => Number(v ?? 0);
const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
const ADDON_CLASS = '추가구성상품';

/** A sellable item on one store: product id (or name, for smartstore add-ons and unknown class). */
type Source = { store: 'cafe24' | 'smartstore'; id: string | null; key: string; names: string[] };

/**
 * Group for each source: a name match wins (newest name first) and is remembered by product id;
 * without a match, the remembered group for the id is used, so renamed products stay grouped.
 */
async function resolveGroups(db: Db, sources: Source[]): Promise<Map<string, ProductGroup | null>> {
  const out = new Map<string, ProductGroup | null>();
  const learned: Array<typeof productLinks.$inferInsert> = [];
  const unresolved: Source[] = [];
  for (const s of sources) {
    const match = (s.store === 'cafe24' ? cafe24Group : smartstoreGroup);
    const name = s.names.find((x) => match(x));
    const g = name ? match(name) : null;
    out.set(s.key, g);
    if (g && s.id) learned.push({ store: s.store, productId: s.id, groupId: g.id, matchedName: name, updatedAt: new Date() });
    if (!g && s.id) unresolved.push(s);
  }
  try {
    if (unresolved.length) {
      const links = await db
        .select()
        .from(productLinks)
        .where(inArray(sql`${productLinks.store} || ':' || ${productLinks.productId}`, unresolved.map((s) => `${s.store}:${s.id}`)));
      const byKey = new Map(links.map((l) => [`${l.store}:${l.productId}`, l.groupId]));
      for (const s of unresolved) {
        const id = byKey.get(`${s.store}:${s.id}`);
        if (id) out.set(s.key, groupById(id));
      }
    }
    if (learned.length) {
      await db
        .insert(productLinks)
        .values(learned)
        .onConflictDoUpdate({
          target: [productLinks.store, productLinks.productId],
          set: { groupId: sql`excluded.group_id`, matchedName: sql`excluded.matched_name`, updatedAt: sql`excluded.updated_at` },
        });
    }
  } catch (e) {
    console.error('[products] link lookup failed:', e instanceof Error ? e.message : e);
  }
  return out;
}

/**
 * Top products ranked by orders, then revenue. 자사몰 numbers come from tracker events (views, carts,
 * purchases with item price x quantity); 스마트스토어 from product orders (paid amount). Orders are
 * distinct orders per product line, so an order holding two variants of one product counts once.
 */
export async function getTopProducts(db: Db, r: DateRange, limit = 10, store: Store = 'cafe24', vendor: VendorMode = 'include'): Promise<ProductRow[]> {
  const none = Promise.resolve([] as Record<string, unknown>[]);
  const [views, buys, ss] = await Promise.all([
    store === 'smartstore' || store === 'coupang'
      ? none
      : rows<Record<string, unknown>>(
          db,
          sql`select props->>'product_no' as pno,
              array_agg(distinct props->>'product_name') filter (where props->>'product_name' is not null) as names,
              (array_agg(props->>'product_name' order by received_at desc))[1] as latest,
              (count(*) filter (where event_type = 'product_view'))::int as views,
              (count(*) filter (where event_type = 'add_to_cart'))::int as add_to_carts
            from events
            where event_type in ('product_view','add_to_cart') and props->>'product_no' is not null
              and ${inRange('received_at', r)}
            group by 1`,
        ),
    store === 'smartstore' || store === 'coupang'
      ? none
      : rows<Record<string, unknown>>(
          db,
          sql`select i->>'product_no' as pno, i->>'product_name' as name, e.id::text as order_key,
              coalesce((i->>'price')::numeric, 0) * coalesce((i->>'quantity')::numeric, 1) as amount
            from events e,
              jsonb_array_elements(case when jsonb_typeof(e.props->'items') = 'array' then e.props->'items' else '[]'::jsonb end) i
            where e.event_type = 'purchase' and i->>'product_no' is not null and ${inRange('e.received_at', r)}`,
        ),
    store === 'cafe24' || store === 'coupang'
      ? none
      : rows<Record<string, unknown>>(
          db,
          sql`select product_id, product_name, product_class, order_id, payment_amount::float8 as amount
            from smartstore_product_orders
            where product_name is not null and ${inRange('payment_date', r)} and ${vendorFilterSql(vendor)}
            order by payment_date desc`,
        ),
  ]);

  // Collect sources with their names (newest first where known).
  const sources = new Map<string, Source>();
  const source = (store: Source['store'], id: string | null, key: string) => {
    let s = sources.get(key);
    if (!s) sources.set(key, (s = { store, id, key, names: [] }));
    return s;
  };
  const addName = (s: Source, name: unknown) => {
    if (typeof name === 'string' && name && !s.names.includes(name)) s.names.push(name);
  };
  for (const d of views) {
    const s = source('cafe24', String(d.pno), `c24:${d.pno}`);
    addName(s, d.latest);
    for (const x of (d.names as string[] | null) ?? []) addName(s, x);
  }
  for (const d of buys) addName(source('cafe24', String(d.pno), `c24:${d.pno}`), d.name);
  const ssKey = (d: Record<string, unknown>) =>
    d.product_class && d.product_class !== ADDON_CLASS && d.product_id ? `ss:${d.product_id}` : `ssn:${d.product_name}`;
  for (const d of ss) {
    const key = ssKey(d);
    addName(source('smartstore', key.startsWith('ss:') ? String(d.product_id) : null, key), d.product_name);
  }

  const groups = await resolveGroups(db, [...sources.values()]);

  type Acc = ProductRow & { c24Orders: Set<string>; ssOrders: Set<string> };
  const lines = new Map<string, Acc>();
  const line = (src: Source): Acc => {
    const g = groups.get(src.key) ?? null;
    const key = g ? g.id : src.key;
    let row = lines.get(key);
    if (!row) {
      const name = g ? g.name : clean(src.names[0] ?? src.key);
      row = { key, name, views: 0, addToCarts: 0, orders: 0, revenue: 0, cafe24: null, smartstore: null, c24Orders: new Set(), ssOrders: new Set() };
      lines.set(key, row);
    }
    return row;
  };
  const part = (row: Acc, s: Source) => {
    const p = (s.store === 'cafe24' ? (row.cafe24 ??= empty()) : (row.smartstore ??= empty()));
    for (const name of s.names) if (!p.names.includes(name)) p.names.push(name);
    return p;
  };

  for (const d of views) {
    const s = sources.get(`c24:${d.pno}`)!;
    const p = part(line(s), s);
    p.views += n(d.views);
    p.addToCarts += n(d.add_to_carts);
  }
  for (const d of buys) {
    const s = sources.get(`c24:${d.pno}`)!;
    const row = line(s);
    const p = part(row, s);
    p.revenue += n(d.amount);
    if (!row.c24Orders.has(String(d.order_key))) {
      row.c24Orders.add(String(d.order_key));
      p.orders += 1;
    }
  }
  for (const d of ss) {
    const s = sources.get(ssKey(d))!;
    const row = line(s);
    const p = part(row, s);
    p.revenue += n(d.amount);
    if (!row.ssOrders.has(String(d.order_id))) {
      row.ssOrders.add(String(d.order_id));
      p.orders += 1;
    }
  }

  const out: ProductRow[] = [];
  for (const acc of lines.values()) {
    const row: ProductRow = { key: acc.key, name: acc.name, views: 0, addToCarts: 0, orders: 0, revenue: 0, cafe24: acc.cafe24, smartstore: acc.smartstore };
    for (const p of [row.cafe24, row.smartstore]) {
      if (!p) continue;
      row.views += p.views;
      row.addToCarts += p.addToCarts;
      row.orders += p.orders;
      row.revenue += p.revenue;
    }
    out.push(row);
  }
  return out.sort((a, b) => b.orders - a.orders || b.revenue - a.revenue || b.views - a.views).slice(0, limit);
}

const empty = (): ProductPart => ({ views: 0, addToCarts: 0, orders: 0, revenue: 0, names: [] });
