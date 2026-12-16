import { statistics, type OrderStatistics } from '@/services/order';
import { useCallback, useEffect, useState } from 'react';

const emptySummary: OrderStatistics = {
  buyMoney: '0',
  sellMoney: '0',
  number: '0',
  otherCost: '0',
  settlementMoney: '0',
  profit: '0',
  orderCount: '0',
};

export default function useOrderStatistics(conditions: Record<string, unknown>, orderCount: number | undefined) {
  const hasOrders = orderCount !== undefined && orderCount > 0;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    conditions: Record<string, unknown>;
    attempt: number;
    data: OrderStatistics | null;
  }>();
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!hasOrders) return;
    let active = true;
    statistics(conditions).then(
      (data) => {
        if (active) setResult({ conditions, attempt, data });
      },
      () => {
        if (active) setResult({ conditions, attempt, data: null });
      },
    );
    return () => {
      active = false;
    };
  }, [conditions, attempt, hasOrders]);

  const latest = hasOrders && result?.conditions === conditions && result.attempt === attempt ? result : undefined;
  return {
    summary: orderCount === 0 ? emptySummary : latest?.data,
    loading: orderCount !== 0 && !latest,
    failed: latest?.data === null,
    refresh,
  };
}
