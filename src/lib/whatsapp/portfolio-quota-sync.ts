import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';
import { parseMessagingLimit } from '@/lib/whatsapp/phone-health';

const VERIFIED_REFRESH_MS = 6 * 60 * 60_000;
const FAILED_REFRESH_MS = 10 * 60_000;

interface Config {
  account_id: string;
  phone_number_id: string;
  waba_id: string;
  access_token: string;
}

interface MetaWaba {
  name?: string;
  owner_business_info?: { id?: string };
  health_status?: { entities?: { entity_type?: string; id?: string }[] };
  whatsapp_business_manager_messaging_limit?: string;
}

async function readMetaFields(version: string, id: string, fields: string, token: string, signal: AbortSignal) {
  const url = new URL(`https://graph.facebook.com/${version}/${id}`);
  url.searchParams.set('fields', fields);
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store' });
    return response.ok ? await response.json() as MetaWaba : null;
  } catch {
    return null;
  }
}

/** Only Meta responses may assign a portfolio or lift its safe default. */
export async function readWhatsAppPortfolioQuota(config: Config, signal: AbortSignal) {
  if (!/^\d+$/.test(config.waba_id) || !/^\d+$/.test(config.phone_number_id)) return null;
  const token = decrypt(config.access_token);
  const [owner, status, phone] = await Promise.all([
    readMetaFields('v21.0', config.waba_id, 'name,owner_business_info', token, signal),
    readMetaFields('v27.0', config.waba_id, 'name,health_status,whatsapp_business_manager_messaging_limit', token, signal),
    readMetaFields('v21.0', config.phone_number_id, 'whatsapp_business_manager_messaging_limit', token, signal),
  ]);

  const ownerId = owner?.owner_business_info?.id;
  const healthId = status?.health_status?.entities?.find((entity) => entity.entity_type === 'BUSINESS')?.id;
  // Conflicting ownership data cannot verify an independent quota.
  const id = ownerId && healthId && ownerId !== healthId ? null : (ownerId ?? healthId);
  const limit = parseMessagingLimit(status?.whatsapp_business_manager_messaging_limit)
    ?? parseMessagingLimit(phone?.whatsapp_business_manager_messaging_limit);
  return {
    portfolioId: typeof id === 'string' && /^\d+$/.test(id) ? id : null,
    metaCap: limit?.kind === 'tier' ? Math.min(limit.perDay, 1_000_000) : limit?.kind === 'unlimited' ? 1_000_000 : null,
    wabaName: owner?.name ?? status?.name ?? null,
  };
}

export async function refreshWhatsAppPortfolioQuotas(db: SupabaseClient) {
  const [configs, known] = await Promise.all([
    db.from('whatsapp_config').select('account_id, phone_number_id, waba_id, access_token')
      .eq('status', 'connected').not('waba_id', 'is', null),
    db.from('whatsapp_portfolio_quotas')
      .select('account_id, phone_number_id, waba_id, portfolio_id, meta_cap, discovered_at, checked_at'),
  ]);
  if (configs.error || known.error) throw new Error('Could not read WhatsApp portfolio configuration');
  const cached = new Map((known.data ?? []).map((row) => [row.account_id, row]));
  const now = Date.now();
  const due = (configs.data ?? []).filter((config) => {
    const row = cached.get(config.account_id);
    if (!row || row.phone_number_id !== config.phone_number_id || row.waba_id !== config.waba_id) return true;
    const verified = row.portfolio_id && row.meta_cap && row.discovered_at;
    return (!verified || now - Date.parse(row.discovered_at) >= VERIFIED_REFRESH_MS)
      && now - Date.parse(row.checked_at) >= FAILED_REFRESH_MS;
  });

  const signal = AbortSignal.timeout(5_000);
  // A shared timeout keeps discovery within the scheduled worker's budget.
  await Promise.all(due.slice(0, 12).map(async (config) => {
    const result = await readWhatsAppPortfolioQuota(config, signal).catch(() => null);
    const { error } = await db.rpc('record_whatsapp_portfolio_quota', {
      p_account_id: config.account_id, p_phone_number_id: config.phone_number_id, p_waba_id: config.waba_id,
      p_portfolio_id: result?.portfolioId ?? null,
      p_meta_cap: result?.metaCap ?? null,
      p_waba_name: result?.wabaName ?? null,
    });
    if (error) console.error('[broadcast worker] Could not save WhatsApp portfolio policy', error.code);
  }));
}
