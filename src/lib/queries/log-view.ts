import type { LogRow } from './logs';
import type { LogRowView } from '@/components/logs/log-table';

export function toLogView(r: LogRow): LogRowView {
  return { ...r, receivedAt: r.receivedAt.toISOString(), occurredAt: r.occurredAt ? r.occurredAt.toISOString() : null };
}
