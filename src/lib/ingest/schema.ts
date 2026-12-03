import { z } from 'zod';

export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_EVENTS = 30;

export const EVENT_TYPES = [
  'page_view',
  'page_leave',
  'product_list_view',
  'product_view',
  'add_to_cart',
  'begin_checkout',
  'purchase',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const s = (max: number) => z.string().max(max).nullish();

export const TouchSchema = z.object({
  utm: z
    .object({ source: s(300), medium: s(300), campaign: s(300), term: s(300), content: s(300) })
    .nullish(),
  clickIds: z
    .record(z.string().max(32), z.string().max(300))
    .refine((o) => Object.keys(o).length <= 10)
    .nullish(),
  lid: s(64),
  ref: s(2048),
  landing: z.string().max(2048).nullish(),
  ts: z.number().finite().nullish(),
});
export type Touch = z.infer<typeof TouchSchema>;

export const EnvelopeSchema = z.object({
  v: z.literal(1),
  vid: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  sid: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  isNewVisitor: z.boolean().catch(false),
  visitCount: z.number().int().min(1).max(1_000_000).catch(1),
  sessionStart: z.boolean().catch(false),
  ft: TouchSchema.nullish().catch(null),
  lt: TouchSchema.nullish().catch(null),
  events: z.array(z.unknown()),
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

export const EventSchema = z.object({
  t: z.enum(EVENT_TYPES),
  ts: z.number().finite(),
  url: z.string().min(1).max(2048),
  title: s(500),
  ref: s(2048),
  prev: s(2048),
  engagedMs: z.number().finite().min(0).nullish(),
  props: z.record(z.string(), z.unknown()).nullish(),
});
export type RawEvent = z.infer<typeof EventSchema>;
