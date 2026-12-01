'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DELIVERY_TIME_ZONE, type DeliveryPlan } from '@/lib/whatsapp/delivery-plan';

export interface ClientDeliveryQueue {
  id: string;
  name?: string;
  plan: DeliveryPlan;
}

export function DeliveryQueueTabs({ queues, children }: {
  queues: ClientDeliveryQueue[];
  children?: ReactNode;
}) {
  const t = useTranslations('Broadcasts.queue');
  const format = useFormatter();
  return (
    <Tabs defaultValue="live" className="gap-3">
      <TabsList aria-label={t('title')}>
        <TabsTrigger value="live">{t('liveTab')}</TabsTrigger>
        <TabsTrigger value="upcoming">{t('upcomingTab')}</TabsTrigger>
      </TabsList>
      <TabsContent value="live">
        {children ?? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {queues.map(({ id, name, plan }) => (
              <li key={id} className="rounded-xl border border-border bg-card p-4">
                <h3 className="font-medium text-foreground">{name}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-2">
                  {(['sendingNow', 'pending'] as const).map((key) => (
                    <div key={key} className="rounded-md bg-muted p-2">
                      <dt className="text-xs text-muted-foreground">{t(key)}</dt>
                      <dd className="text-lg font-semibold tabular-nums">{format.number(plan[key])}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
      <TabsContent value="upcoming" className="space-y-3">
        <p className="text-xs text-muted-foreground">{t('forecastNote')}</p>
        {queues.length === 0 && <p className="text-muted-foreground">{t('forecastUnavailable')}</p>}
        <ul className="grid gap-3">
          {queues.map(({ id, name, plan }) => (
            <li key={id} className="rounded-xl border border-border bg-card p-4">
              {name && <h3 className="font-medium text-foreground">{name}</h3>}
              {plan.pending === 0 ? (
                <p className="text-muted-foreground">{t('forecastEmpty')}</p>
              ) : (
                <>
                  <p className="text-muted-foreground">{t('forecastTotal', { count: format.number(plan.pending) })}</p>
                  {plan.days.length > 0 && (
                    <dl className="mt-2 divide-y divide-border">
                      {plan.days.map(({ date, count }) => (
                        <div key={date} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                          <dt>{format.dateTime(new Date(`${date}T12:00:00Z`), {
                            timeZone: DELIVERY_TIME_ZONE, weekday: 'long', day: 'numeric', month: 'short', year: 'numeric',
                          })}</dt>
                          <dd className="font-medium tabular-nums">{t('forecastMessages', { count })}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {plan.undated > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">{t('forecastUndated', { count: format.number(plan.undated) })}</p>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </TabsContent>
    </Tabs>
  );
}
