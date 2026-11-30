import type { SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_DAILY_CAP = 240;
const MAX_UNVERIFIED_DAILY_CAP = 250;

export function getDailyMessageCap(): number {
  const configured = Number(process.env.DAILY_MESSAGE_CAP);
  if (!Number.isInteger(configured) || configured < 1) return DEFAULT_DAILY_CAP;
  return Math.min(configured, MAX_UNVERIFIED_DAILY_CAP);
}

export async function getWhatsAppDailyUsage(db: SupabaseClient) {
  const cap = getDailyMessageCap();
  const { data, error } = await db.rpc('get_whatsapp_24h_usage');
  if (error)
    throw new Error(`WhatsApp daily usage lookup failed: ${error.message}`);
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0) {
    throw new Error('WhatsApp daily usage lookup returned an invalid count');
  }
  return { used: data, cap, remaining: Math.max(0, cap - data) };
}
