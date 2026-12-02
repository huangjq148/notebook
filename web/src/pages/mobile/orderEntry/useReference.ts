import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queryRecentContacts, queryRecentProductPrices } from '@/services/order';
import type { RecentContact, RecentProduct } from './types';

// 联想与带价的数据源。一次拉全量、进程内缓存 5 分钟：
// 录入过程不需要实时性，但只要切换页面就重新拉会把「聚焦即出联想」拖慢。

const CACHE_TTL = 5 * 60 * 1000;

type ReferenceState = {
  contacts: RecentContact[];
  products: RecentProduct[];
  priceMap: Record<string, RecentProduct>;
  loadedAt: number;
};

const emptyState: ReferenceState = { contacts: [], products: [], priceMap: {}, loadedAt: 0 };

let cache: ReferenceState = emptyState;
let inflight: Promise<ReferenceState> | null = null;

const fetchAll = (): Promise<ReferenceState> => {
  if (inflight) return inflight;
  inflight = Promise.all([queryRecentContacts(), queryRecentProductPrices()])
    .then(([contacts, products]) => {
      const priceMap: Record<string, RecentProduct> = {};
      products.forEach((product) => {
        priceMap[product.name] = product;
      });
      cache = {
        contacts: Array.isArray(contacts) ? contacts : [],
        products: Array.isArray(products) ? products : [],
        priceMap,
        loadedAt: Date.now(),
      };
      return cache;
    })
    .catch(() => {
      // 连不上服务器时不阻断录入：联想与带价降级为空，手填仍然可用
      cache = { ...emptyState, loadedAt: Date.now() };
      return cache;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
};

export type ReferenceApi = {
  contacts: RecentContact[];
  products: RecentProduct[];
  /** 产品名 → 最近一次成交价，未命中返回 undefined */
  priceOf: (name: string) => RecentProduct | undefined;
  contactNames: string[];
  productNames: string[];
  loading: boolean;
  reload: () => void;
};

export const useReference = (): ReferenceApi => {
  const [state, setState] = useState<ReferenceState>(cache);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);

  const load = useCallback((force = false) => {
    if (!force && cache.loadedAt && Date.now() - cache.loadedAt < CACHE_TTL) {
      setState(cache);
      return;
    }
    setLoading(true);
    fetchAll()
      .then((next) => {
        if (mounted.current) setState(next);
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const reload = useCallback(() => load(true), [load]);

  // 返回值必须稳定：它进了录入页回调的依赖数组，一变就会让 20 张卡片集体重渲染。
  // 名称顺手过滤掉空值：联想层直接对 name 调用 startsWith，一条脏数据就会白屏。
  return useMemo(
    () => ({
      contacts: state.contacts,
      products: state.products,
      priceOf: (name: string) => state.priceMap[name.trim()],
      contactNames: state.contacts
        .map((item) => item.name)
        .filter((name): name is string => typeof name === 'string' && name.length > 0),
      productNames: state.products
        .map((item) => item.name)
        .filter((name): name is string => typeof name === 'string' && name.length > 0),
      loading,
      reload,
    }),
    [state, loading, reload],
  );
};
