import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  getDailyMessageCap,
  getWhatsAppDailyUsage,
} from './broadcast-daily-cap';

afterEach(() => vi.unstubAllEnvs());

describe('rolling WhatsApp cap configuration', () => {
  it.each([
    [undefined, 240],
    ['0', 240],
    ['invalid', 240],
    ['2.5', 240],
    ['125', 125],
    ['999', 250],
  ])('uses the safe daily limit for %s', (configured, expected) => {
    vi.stubEnv('DAILY_MESSAGE_CAP', configured);
    expect(getDailyMessageCap()).toBe(expected);
  });

  it('reports zero remaining when the configured cap is below recent usage', async () => {
    vi.stubEnv('DAILY_MESSAGE_CAP', '150');
    const rpc = vi.fn().mockResolvedValue({ data: 200, error: null });
    const db = { rpc } as unknown as SupabaseClient;
    await expect(getWhatsAppDailyUsage(db)).resolves.toEqual({
      used: 200,
      cap: 150,
      remaining: 0,
    });
    expect(rpc).toHaveBeenCalledWith('get_whatsapp_24h_usage');
  });
});
