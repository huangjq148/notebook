import { createOrderBatch, queryOrder } from '@/services/order';
import { useUser } from '@/store';
import classNames from 'classnames';
import dayjs from 'dayjs';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AppBar from './components/AppBar';
import ImagePreview from './components/ImagePreview';
import { Toast, useToast } from './components/Overlay';
import { ArrowUpIcon, CheckIcon, EmptyOrderIcon, OfflineIcon, SearchIcon } from './components/icons';
import { formatAmount, orderAmount, toDecimal } from './money';
import { readDrafts, readOutbox, removeOutbox } from './storage';
import type { MobileOrder } from './types';
import useOrderStatistics from '@/hooks/useOrderStatistics';
import { formatQuantity } from '@/utils/orderMoney';
import { useImageExport } from './useImageExport';
import styles from './Home.module.less';
import { setViewMode } from '@/utils/device';
import ChangePasswordModal from '@/components/ChangePasswordModal';
import VersionInfo from '@/components/VersionInfo';

const PAGE_SIZE = 20;
const WEEK = 6;

/**
 * 汇总卡收起会让滚动区变高（顶栏 + 汇总卡一共缩掉一百来像素）。
 * 这个「自己把自己变高」的副作用会带来两个坑，都得在这里挡住：
 * 1. 收起后 scrollTop 被钳回 0 → 又触发一次 scroll → 展开 → 再溢出，能自己转起来；
 * 2. 可滚量本来就不多时收起，会把滚动能力吃光：用户既滚不动、也收不到 scroll
 *    事件，汇总卡就永远卡在收起态（「拉上去了拉不下来」）。
 * 所以：收起前要求剩下的可滚量还够回拉，收起后过渡结束再兜一次底。
 */
const COMPACT_ON = 56;
const COMPACT_OFF = 24;
/** 顶栏 + 汇总卡收起省下的高度：先用估值，第一次稳定收起后按实测覆盖 */
const HEADER_SAVING_SEED = 140;
/** 收起后至少要留下的可滚量。比 COMPACT_OFF 多一截，量错几像素也不会立刻被回弹 */
const COLLAPSE_MARGIN = 48;
/** 与 .summary / .meta 的 0.2s、.home 的 0.18s 过渡对齐，留一点余量 */
const SETTLE_MS = 320;

/**
 * 汇总条的分段现在同时作用于「汇总数字」和「下面的列表」。
 * 只留今天/近 7 天的话，早上打开首页必然空列表、翻不了旧账，
 * 所以补一个「全部」：今天 → 近 7 天 → 全部，一档档放宽。
 */
type Range = 'today' | 'week' | 'all';

const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: '今天' },
  { key: 'week', label: '近 7 天' },
  { key: 'all', label: '全部' },
];

/** 汇总数字的口径说明：两档都是 0 时，靠这行字才能看出确实切换了 */
const RANGE_CAPTION: Record<Range, string> = {
  today: '今日合计',
  week: '近 7 天合计',
  all: '全部合计',
};

const splitAmount = (value: string) => {
  const [integer, decimal] = value.split('.');
  return { integer, decimal: decimal ?? '00' };
};

const timeText = (order: MobileOrder) => {
  const created = order.createTime || '';
  // 新数据 createTime 是「YYYY-MM-DD HH:mm:ss」，历史数据只到日期
  if (created.length >= 16) return created.slice(11, 16);
  const day = (order.orderTime || created).slice(0, 10);
  if (!day) return '';
  return day === dayjs().format('YYYY-MM-DD') ? '今天' : day.slice(5).replace('-', '/');
};

const Home = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const userInfo = useUser((store) => store.userInfo);
  const getUserInfo = useUser((store) => store.getUserInfo);
  const userId = userInfo.id || '';

  const [range, setRange] = useState<Range>('today');
  const [orders, setOrders] = useState<MobileOrder[]>([]);
  const [listTotal, setListTotal] = useState<{ query: Record<string, string>; total: number }>();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [failedPage, setFailedPage] = useState<{ number: number; replace: boolean } | null>(null);
  const [draftCount, setDraftCount] = useState(0);
  const [outboxCount, setOutboxCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [highlightIds, setHighlightIds] = useState<number[]>([]);
  // 往下翻时汇总卡收成一行，把屏幕让给列表
  const [compact, setCompact] = useState(false);
  const [showToTop, setShowToTop] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  // 导出图片：进入多选后卡片变勾选，底部换成「全选 / 生成图片」
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const { text: toastText, show: showToast } = useToast();
  const {
    preview,
    busy: exporting,
    saving,
    open: openPreview,
    close: closePreview,
    save: saveImage,
  } = useImageExport(showToast);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // 收起态的当前值（见文件顶部 COMPACT_* 的说明）
  const compactRef = useRef(false);
  const settleTimerRef = useRef<number | undefined>(undefined);
  /** 上次切换收起态的时间：过渡中的 clientHeight 是旧值，不能拿来量收缩量 */
  const lastToggleAtRef = useRef(0);
  /** 收起实际省下的高度，第一次收起后由实测覆盖 */
  const headerSavingRef = useRef(HEADER_SAVING_SEED);
  /** 这组数据下收起被判定过「没意义」（收起后整屏放得下），别反复试 */
  const noCollapseRef = useRef(false);
  const syncingRef = useRef(false);
  // 长按卡片进入选择模式：抬手后浏览器还会补一次 click，用这个标记吃掉它
  const longPressRef = useRef(false);
  const pressTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!userInfo.id) {
      getUserInfo().catch(() => undefined);
    }
  }, [userInfo.id, getUserInfo]);

  // 提交成功后带过来的新记录 id：高亮 2 秒后恢复。
  // 同时看这条单的日期——补录昨天的单时，首页若停在「今天」会看不到刚录的记录。
  useEffect(() => {
    const state = location.state as { highlightIds?: number[]; highlightDate?: string } | null;
    const ids = state?.highlightIds;
    if (!ids?.length) return;

    const orderDate = state?.highlightDate;
    if (orderDate) {
      const diff = dayjs().startOf('day').diff(dayjs(orderDate).startOf('day'), 'day');
      if (diff !== 0) {
        setRange(diff > 0 && diff <= WEEK ? 'week' : 'all');
      }
    }

    setHighlightIds(ids);
    navigate(location.pathname, { replace: true, state: null });
    const timer = window.setTimeout(() => setHighlightIds([]), 2000);
    return () => window.clearTimeout(timer);
  }, [location.state, location.pathname, navigate]);

  // 日期区间：今天 / 近 7 天 / 全部。汇总与列表共用同一份条件，口径不会打架。
  const rangeQuery = useMemo<Record<string, string>>((): Record<string, string> => {
    if (range === 'all') return {};
    const today = dayjs();
    const start = range === 'today' ? today : today.subtract(WEEK, 'day');
    return {
      startCreateDate: start.format('YYYY-MM-DD'),
      endCreateDate: today.format('YYYY-MM-DD'),
    };
  }, [range]);

  const query = useMemo(() => ({ ...rangeQuery, ...(search ? { keyword: search } : {}) }), [rangeQuery, search]);
  const filteredTotal = listTotal?.query === query ? listTotal.total : undefined;
  const total = filteredTotal ?? 0;
  const {
    summary,
    loading: summaryLoading,
    failed: summaryFailed,
    refresh: loadSummary,
  } = useOrderStatistics(query, filteredTotal);

  const activeQuery = useRef(query);
  const requestSeq = useRef(0);
  const pagePending = useRef(false);
  const fetchPage = useCallback(async (nextPage: number, replace: boolean) => {
    if (pagePending.current && !replace) return;
    const seq = ++requestSeq.current;
    pagePending.current = true;
    setLoading(true);
    if (replace) setListTotal(undefined);
    const conditions = activeQuery.current;
    try {
      const result = await queryOrder({
        ...conditions,
        current: nextPage,
        pageSize: PAGE_SIZE,
      });
      if (seq !== requestSeq.current) return;

      const content = result?.content ?? [];
      if (replace) {
        setOrders(content);
        const loadedIds = new Set(content.map((order) => order.id));
        setSelectedIds((current) => current.filter((id) => loadedIds.has(id)));
      } else {
        setOrders((current) => {
          const loadedIds = new Set(current.map((order) => order.id));
          return [...current, ...content.filter((order) => !loadedIds.has(order.id))];
        });
      }
      if (typeof result?.total === 'number') setListTotal({ query: conditions, total: result.total });
      setPage(nextPage);
      setFailedPage(null);
    } catch {
      if (seq === requestSeq.current) setFailedPage({ number: nextPage, replace });
    } finally {
      if (seq === requestSeq.current) {
        pagePending.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(keyword.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  useLayoutEffect(() => {
    activeQuery.current = query;
    setOrders([]);
    setFailedPage(null);
    fetchPage(1, true);
    return () => {
      requestSeq.current += 1;
    };
  }, [fetchPage, query]);

  // 切换日期档位 / 改搜索词后回到列表顶部，否则会停在上一档的滚动位置看着像没刷新
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    window.clearTimeout(settleTimerRef.current);
    // 换了数据集之后列表可能只剩几条，收起态没有意义，直接摊开
    noCollapseRef.current = false;
    if (compactRef.current) {
      compactRef.current = false;
      setCompact(false);
    }
  }, [range, search]);

  // 列表变长（翻页/新增单子）后可滚量变大，之前「没意义」的判定要作废
  useEffect(() => {
    noCollapseRef.current = false;
  }, [orders.length]);

  // 滚动位置驱动两个视觉状态：汇总卡收窄、回到顶部按钮出现。
  // 直接 setState：值没变时 React 会自己跳过重渲染，比 rAF 合帧更稳
  //（无头环境/后台标签页 rAF 可能不触发，会导致状态永远不更新）。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    const expand = () => {
      if (!compactRef.current) return;
      compactRef.current = false;
      setCompact(false);
    };

    /** 切换收起态；过渡结束后量一次真实收缩量，并兜一次「卡死」的底 */
    const applyCompact = (next: boolean) => {
      if (compactRef.current === next) return;

      // padding / max-height 都是过渡的，只有稳定态量到的 clientHeight 才可信
      const before = el.clientHeight;
      const settled = performance.now() - lastToggleAtRef.current > SETTLE_MS;
      lastToggleAtRef.current = performance.now();
      compactRef.current = next;
      setCompact(next);

      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        if (next && settled) {
          headerSavingRef.current = Math.max(0, el.clientHeight - before);
        }
        // 兜底：收起后列表整屏放得下 —— 这时候滚不动，也就不会再有 scroll 事件，
        // 汇总卡会永远卡在收起态。直接摊开，并记住这组数据别再收起。
        if (compactRef.current && el.scrollHeight - el.clientHeight <= COLLAPSE_MARGIN) {
          noCollapseRef.current = true;
          expand();
        }
      }, SETTLE_MS);
    };

    const onScroll = () => {
      const top = el.scrollTop;
      // 回顶按钮是 fixed，不参与布局，不受收起态影响
      setShowToTop(top > 360);

      if (compactRef.current) {
        if (top < COMPACT_OFF) expand();
        return;
      }
      if (top <= COMPACT_ON || noCollapseRef.current) return;

      // 收起会把这部分高度还给列表：剩下的可滚量得够再把卡片拉出来，
      // 否则一收起 scrollTop 就被钳到 0，之后就再也滚不动了
      const room = el.scrollHeight - el.clientHeight;
      if (room - headerSavingRef.current > COLLAPSE_MARGIN) applyCompact(true);
    };

    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });

    // 转屏/改窗口大小后高度关系全变了：重新给一次收起机会，收起态也要复查一遍
    const onResize = () => {
      noCollapseRef.current = false;
      if (compactRef.current && el.scrollHeight - el.clientHeight <= COLLAPSE_MARGIN) expand();
    };
    window.addEventListener('resize', onResize);

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  // 触底加载：首屏 20 条，滚动到哨兵再拉下一页
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting || activeQuery.current !== query) return;
        if (loading || failedPage) return;
        if (page * PAGE_SIZE >= total) return;
        fetchPage(page + 1, false);
      },
      { root, rootMargin: '120px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [fetchPage, loading, failedPage, page, query, total]);

  const refreshLocalState = useCallback(() => {
    if (!userId) return;
    setDraftCount(readDrafts(userId).length);
    setOutboxCount(readOutbox(userId).length);
  }, [userId]);

  /** 恢复网络后按顺序自动提交待同步批次，沿用原 requestId */
  const flushOutbox = useCallback(async () => {
    if (!userId || syncingRef.current) return;
    const batches = readOutbox(userId);
    if (!batches.length) return;

    syncingRef.current = true;
    setSyncing(true);
    let submitted = 0;
    for (const batch of batches) {
      try {
        const result = await createOrderBatch(batch.requestId, batch.orders);
        if (!result || !Array.isArray(result.orderIds) || result.orderIds.length !== batch.orders.length) {
          break;
        }
        removeOutbox(userId, batch.requestId);
        submitted += 1;
      } catch {
        // 服务端可能已提交（replayed 也会走成功分支），失败就停下等下次
        break;
      }
    }
    syncingRef.current = false;
    setSyncing(false);
    refreshLocalState();
    if (submitted) {
      showToast(`已同步 ${submitted} 批`);
      loadSummary();
      fetchPage(1, true);
    }
  }, [fetchPage, loadSummary, refreshLocalState, showToast, userId]);

  useEffect(() => {
    refreshLocalState();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      flushOutbox();
    }
    const onOnline = () => flushOutbox();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushOutbox, refreshLocalState]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshLocalState();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshLocalState]);

  // 换档位或改搜索后，已选中的订单可能已经不在列表里，直接清空
  useEffect(() => {
    setSelectedIds([]);
  }, [range, search]);

  useEffect(() => () => window.clearTimeout(pressTimerRef.current), []);

  const enterSelect = (id?: number) => {
    setSelectMode(true);
    if (typeof id === 'number') setSelectedIds([id]);
  };

  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };

  // 切到电脑版：先把偏好落盘，否则视图兜底会把人再送回移动端
  const goDesktop = () => {
    setViewMode('pc');
    navigate('/orders', { replace: true });
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectableIds = orders.map((order) => order.id).filter((id): id is number => typeof id === 'number');
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : selectableIds);
  };

  const handleExport = () => {
    const picked = orders.filter((order) => typeof order.id === 'number' && selectedIds.includes(order.id));
    if (!picked.length) {
      showToast('先点选要导出的订单');
      return;
    }
    if (!loading && !failedPage?.replace) openPreview(picked);
  };

  /** 长按 480ms 进入选择模式并选中这张卡；滚动会触发 pointercancel 取消 */
  const handlePressStart = (order: MobileOrder) => {
    if (selectMode || typeof order.id !== 'number') return;
    window.clearTimeout(pressTimerRef.current);
    longPressRef.current = false;
    pressTimerRef.current = window.setTimeout(() => {
      longPressRef.current = true;
      enterSelect(order.id as number);
      // 抬手后浏览器一定会补一次 click（被上面的标记吃掉）；
      // 万一某些浏览器不补，700ms 后复位，避免下次点击被误吞
      window.setTimeout(() => {
        longPressRef.current = false;
      }, 700);
    }, 480);
  };

  const handlePressEnd = () => {
    window.clearTimeout(pressTimerRef.current);
  };

  const handleCardClick = (order: MobileOrder) => {
    if (longPressRef.current) {
      longPressRef.current = false;
      return;
    }
    if (selectMode) {
      if (typeof order.id === 'number') toggleSelect(order.id);
      return;
    }
    navigate(`/mobile/orders/detail/${order.id}`);
  };

  const amount = splitAmount(formatAmount(summary?.settlementMoney));
  const profitValue = toDecimal(summary?.profit);
  const pieces = formatQuantity(summary?.number);
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dayjs().day()];

  return (
    <div className={styles.page}>
      <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />
      <AppBar
        variant="home"
        compact={compact}
        title={selectMode ? `已选 ${selectedIds.length} 条` : '我的订单'}
        subtitle={
          selectMode ? '点选要导出的订单，也可以长按任意一条进入' : `${dayjs().format('M 月 D 日')} · ${weekday}`
        }
        draftCount={selectMode ? 0 : draftCount}
        onDraftClick={selectMode ? undefined : () => navigate('/mobile/orders/drafts')}
        onExport={selectMode ? undefined : () => enterSelect()}
        canExport={orders.length > 0}
        onGoDesktop={selectMode ? undefined : goDesktop}
        accountItems={
          selectMode
            ? undefined
            : [
                { key: 'change-password', label: '修改密码', onClick: () => setPasswordModalOpen(true) },
                { type: 'divider' },
                { key: 'version-info', label: <VersionInfo />, disabled: true },
              ]
        }
        right={
          selectMode ? (
            <button type="button" className={styles.barText} onClick={exitSelect}>
              取消
            </button>
          ) : null
        }
      />

      {/* 汇总卡留在滚动区外：往下翻时它只会收窄，不会跟着滚走 */}
      <section className={classNames(styles.summary, compact && styles.summaryCompact)}>
        <div className={styles.segRow}>
          <div className={styles.seg}>
            {RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                className={range === item.key ? styles.segOn : ''}
                aria-pressed={range === item.key}
                onClick={() => setRange(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <span className={styles.segCap}>{search ? '搜索结果 · 含费用合计' : `${RANGE_CAPTION[range]} · 含费用`}</span>
        </div>
        {summaryLoading && !failedPage?.replace && <span role="status">汇总加载中…</span>}
        {summaryFailed && (
          <button type="button" className={styles.stateButton} onClick={loadSummary}>
            汇总加载失败，重试
          </button>
        )}
        {summary && (
          <>
            <div className={styles.amount}>
              <span className={styles.cur}>¥</span>
              {amount.integer}
              <span className={styles.dec}>.{amount.decimal}</span>
              {/* 收起态没有下面的 meta 行，单数件数挪到这里，信息不丢 */}
              <span className={styles.amountCount}>
                {summary.orderCount} 条 · {pieces} 件
              </span>
            </div>
            <div className={styles.meta}>
              <div>
                <b>{summary.orderCount}</b>
                <span>条</span>
              </div>
              <div>
                <b>{pieces}</b>
                <span>件</span>
              </div>
              <div className={profitValue.isNegative() ? styles.metaNegative : styles.metaHighlight}>
                <b>
                  {profitValue.isNegative() ? '−' : ''}¥{formatAmount(profitValue.abs().toFixed(2))}
                </b>
                <span>毛利</span>
              </div>
            </div>
          </>
        )}
      </section>

      <div className={styles.scroll} ref={scrollRef}>
        <div className={styles.search}>
          <SearchIcon />
          <input
            value={keyword}
            placeholder="搜姓名 / 产品"
            aria-label="搜索订单"
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>

        {outboxCount ? (
          <div className={styles.syncBar}>
            <span>{outboxCount} 批订单待同步</span>
            <button type="button" disabled={syncing} onClick={flushOutbox}>
              {syncing ? '同步中…' : '立即同步'}
            </button>
          </div>
        ) : null}

        {failedPage && !loading && !orders.length ? (
          <div className={styles.state}>
            <OfflineIcon />
            <h4>连不上家里的服务器</h4>
            <p>请检查电脑是否开机、手机是否连在同一个 Wi-Fi。</p>
            <button
              type="button"
              className={styles.stateButton}
              onClick={() => {
                loadSummary();
                fetchPage(1, true);
              }}
            >
              重新连接
            </button>
          </div>
        ) : orders.length ? (
          <div className={styles.list}>
            {orders.map((order) => {
              const selected = typeof order.id === 'number' && selectedIds.includes(order.id);
              return (
                <article
                  key={order.id}
                  className={classNames(
                    styles.card,
                    highlightIds.includes(order.id as number) && styles.cardHighlight,
                    selectMode && styles.cardSelectable,
                    selected && styles.cardSelected,
                  )}
                  onClick={() => handleCardClick(order)}
                  onPointerDown={() => handlePressStart(order)}
                  onPointerUp={handlePressEnd}
                  onPointerCancel={handlePressEnd}
                  onPointerLeave={handlePressEnd}
                >
                  {selectMode ? (
                    <span className={classNames(styles.check, selected && styles.checkOn)} aria-hidden="true">
                      {selected ? <CheckIcon /> : null}
                    </span>
                  ) : null}
                  <div className={styles.cardLeft}>
                    <div className={styles.cardName}>{order.contact || '—'}</div>
                    <div className={styles.cardSub}>
                      {order.name}
                      <em>× {order.number}</em>
                    </div>
                  </div>
                  <div className={styles.cardRight}>
                    <div className={styles.cardAmount}>¥{formatAmount(orderAmount(order))}</div>
                    <div className={styles.cardTime}>{timeText(order)}</div>
                  </div>
                </article>
              );
            })}
            {failedPage && (
              <button
                type="button"
                className={styles.stateButton}
                disabled={loading}
                onClick={() => fetchPage(failedPage.number, failedPage.replace)}
              >
                {loading ? '重试中…' : failedPage.replace ? '刷新明细失败，重试' : '加载更多失败，重试'}
              </button>
            )}
          </div>
        ) : loading ? (
          <div className={styles.state}>
            <p>加载中…</p>
          </div>
        ) : (
          <div className={styles.state}>
            <EmptyOrderIcon />
            <h4>
              {search
                ? '没有匹配的订单'
                : range === 'today'
                  ? '今天还没有订单'
                  : range === 'week'
                    ? '近 7 天还没有订单'
                    : '还没有订单'}
            </h4>
            <p>{search ? '换个姓名或产品名，或把日期改成「全部」再试试' : '点下面这条，录入第一单'}</p>
            {!search ? (
              <button
                type="button"
                className={styles.stateButton}
                onClick={() => navigate('/mobile/orders/new', { state: { fresh: true } })}
              >
                ＋ 点这里录入第一单
              </button>
            ) : null}
            {range !== 'all' ? (
              <button type="button" className={styles.stateLink} onClick={() => setRange('all')}>
                {search ? '在全部订单中搜索' : '看看全部订单'}
              </button>
            ) : null}
          </div>
        )}

        <div ref={sentinelRef} className={styles.sentinel} />
      </div>

      <div className={styles.actbar}>
        {selectMode ? (
          <div className={styles.selectBar}>
            <button type="button" className={styles.ghost} onClick={toggleAll}>
              {allSelected ? '取消全选' : `全选已加载的 ${selectableIds.length} 条`}
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={!selectedIds.length || loading || failedPage?.replace || exporting}
              onClick={handleExport}
            >
              {exporting ? '生成中…' : selectedIds.length ? `生成图片 · ${selectedIds.length} 条` : '生成图片'}
            </button>
          </div>
        ) : (
          // fresh：每次点开都是一张空白单（新客户），不带上一单的姓名与明细
          <button
            type="button"
            className={styles.primary}
            onClick={() => navigate('/mobile/orders/new', { state: { fresh: true } })}
          >
            ＋ 录入订单
          </button>
        )}
      </div>

      <button
        type="button"
        className={classNames(styles.toTop, showToTop && styles.toTopOn)}
        aria-label="回到顶部"
        tabIndex={showToTop ? 0 : -1}
        onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
      >
        <ArrowUpIcon />
      </button>

      <Toast text={toastText} />

      <ImagePreview
        open={!!preview}
        url={preview?.url ?? ''}
        count={preview?.count ?? 0}
        saving={saving}
        onClose={closePreview}
        onSave={saveImage}
      />
    </div>
  );
};

export default Home;
