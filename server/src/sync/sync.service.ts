import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';

/**
 * 数据变更探测（轻量版本号）
 *
 * 前端以 6~10s 的间隔请求本接口，只有版本号变化时才真正拉取业务数据，
 * 从而在不引入 WebSocket 的前提下实现「多端近实时同步」，且流量开销极小。
 */
const SYNC_TABLES: Record<string, string> = {
  orders: 'updated_at',
  order_processes: 'updated_at',
  order_claimers: 'claimed_at',
  trace_codes: 'updated_at',
  schedules: 'updated_at',
  customers: 'updated_at',
  employees: 'updated_at',
  shipments: 'updated_at',
  attendance_records: 'created_at',
};

function djb2Hash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) & 0x7fffffff;
  }
  return hash.toString(36);
}

@Injectable()
export class SyncService {
  async getVersion(scope?: string): Promise<{
    version: string;
    tables: Record<string, string>;
  }> {
    const requested = (scope || '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => !!SYNC_TABLES[t]);
    const tables = requested.length > 0 ? requested : Object.keys(SYNC_TABLES);

    const client = getSupabaseClient();
    const entries = await Promise.all(
      tables.map(async (table) => {
        const column = SYNC_TABLES[table];
        try {
          const { data, count, error } = await client
            .from(table)
            .select(column, { count: 'exact' })
            .order(column, { ascending: false, nullsFirst: false })
            .limit(1);
          if (error) {
            return [table, `err#${error.message.slice(0, 20)}`] as const;
          }
          let latest = ((data || []) as unknown as Record<string, string>[])[0]?.[
            column
          ];

          // updated_at 全空时（部分历史数据）退化为取 created_at，避免漏感知变更
          if (!latest && column !== 'created_at') {
            const fallback = await client
              .from(table)
              .select('created_at')
              .order('created_at', { ascending: false, nullsFirst: false })
              .limit(1);
            latest = (
              (fallback.data || []) as unknown as Record<string, string>[]
            )[0]?.created_at;
          }

          return [table, `${latest || '-'}#${count ?? 0}`] as const;
        } catch {
          return [table, 'err'] as const;
        }
      }),
    );

    const tableMap: Record<string, string> = {};
    entries.forEach(([table, value]) => {
      tableMap[table] = value;
    });

    const raw = tables.map((t) => `${t}:${tableMap[t]}`).join('|');
    return { version: djb2Hash(raw), tables: tableMap };
  }
}
