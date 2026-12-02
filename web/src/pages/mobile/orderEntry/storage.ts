import { createRowKey } from './rows';
import type { DraftRecord, OutboxBatch, Row } from './types';

// 草稿与离线队列全部存在本机（PRD 6.3）：
// - 草稿是默认状态，没有「保存草稿」按钮，每次输入 300ms 防抖落盘
// - 队列上限 20 批，超出要先处理，不能静默丢
// 所有写操作都包了 try/catch：隐私模式或存储写满时给出明确失败信号，由页面提示用户。

const DRAFT_PREFIX = 'mobile_order_drafts_';
const OUTBOX_PREFIX = 'mobile_order_outbox_';
const IGNORE_PREFIX = 'mobile_order_name_ignore_';

const OUTBOX_LIMIT = 20;

const draftKey = (userId: string) => `${DRAFT_PREFIX}${userId || 'guest'}`;
const outboxKey = (userId: string) => `${OUTBOX_PREFIX}${userId || 'guest'}`;

const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

/** 返回是否写入成功：失败时页面要提示「存储空间不足」而不是假装保存了 */
const writeJson = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------- 草稿

/**
 * 旧版草稿把姓名写在每一行上（row.contact）。现在姓名是整单唯一的，
 * 读到旧数据时取第一个非空姓名提升到 draft.contact，再把行上的字段剥掉，
 * 避免老草稿读出来是「没有姓名」的状态。
 */
type LegacyRow = Row & { contact?: string; contactInherited?: boolean };
type LegacyDraft = Omit<DraftRecord, 'rows'> & { contact?: string; rows: LegacyRow[] };

const normalizeDraft = (raw: LegacyDraft): DraftRecord => {
  const legacyContact = raw.rows.find((row) => typeof row?.contact === 'string' && row.contact.trim())?.contact ?? '';
  return {
    id: raw.id,
    contact: typeof raw.contact === 'string' ? raw.contact : legacyContact.trim(),
    date: raw.date,
    updatedAt: raw.updatedAt,
    rows: raw.rows.map((row) => ({
      key: row.key || createRowKey(),
      name: row.name ?? '',
      buyPrice: row.buyPrice ?? '',
      sellPrice: row.sellPrice ?? '',
      number: row.number ?? '1',
      otherCost: row.otherCost ?? '0',
      priceHint: row.priceHint,
    })),
  };
};

export const readDrafts = (userId: string): DraftRecord[] => {
  const drafts = readJson<DraftRecord[]>(draftKey(userId), []);
  if (!Array.isArray(drafts)) return [];
  return drafts
    .filter((draft) => draft && draft.id && Array.isArray(draft.rows))
    .map((draft) => normalizeDraft(draft))
    .sort((a, b) => b.updatedAt - a.updatedAt);
};

export const readDraft = (userId: string, id: string): DraftRecord | undefined =>
  readDrafts(userId).find((draft) => draft.id === id);

/** 写入/覆盖一份草稿，返回是否成功 */
export const saveDraft = (userId: string, draft: DraftRecord): boolean => {
  const drafts = readDrafts(userId).filter((item) => item.id !== draft.id);
  drafts.unshift(draft);
  // 只保留最近 20 份，避免 localStorage 被历史草稿撑爆
  return writeJson(draftKey(userId), drafts.slice(0, 20));
};

export const removeDraft = (userId: string, id: string): boolean => {
  const drafts = readDrafts(userId).filter((item) => item.id !== id);
  return writeJson(draftKey(userId), drafts);
};

// ---------------------------------------------------------------- 当前录入
// 「这个标签页正在填的那一单」记在 sessionStorage：
// 刷新还能接着填，但新开标签页、或从首页点「录入订单」进来时不会带出上一次的人。
const ACTIVE_PREFIX = 'mobile_order_active_';

const activeKey = (userId: string) => `${ACTIVE_PREFIX}${userId || 'guest'}`;

export const readActiveDraftId = (userId: string): string => {
  try {
    return sessionStorage.getItem(activeKey(userId)) || '';
  } catch {
    return '';
  }
};

export const saveActiveDraftId = (userId: string, id: string): void => {
  try {
    sessionStorage.setItem(activeKey(userId), id);
  } catch {
    // 隐私模式下写不进去：退化成「刷新可能在草稿箱里找」，不影响录入与提交
  }
};

export const clearActiveDraftId = (userId: string): void => {
  try {
    sessionStorage.removeItem(activeKey(userId));
  } catch {
    // 同上
  }
};

// ---------------------------------------------------------------- 离线队列

export const readOutbox = (userId: string): OutboxBatch[] => {
  const batches = readJson<OutboxBatch[]>(outboxKey(userId), []);
  return Array.isArray(batches) ? batches : [];
};

export const appendOutbox = (userId: string, batch: OutboxBatch): { ok: boolean; full: boolean } => {
  const batches = readOutbox(userId);
  if (batches.length >= OUTBOX_LIMIT) {
    return { ok: false, full: true };
  }
  // 同一个 requestId 只留一份：重试写入时覆盖而不是叠加
  const next = [batch, ...batches.filter((item) => item.requestId !== batch.requestId)];
  return { ok: writeJson(outboxKey(userId), next), full: false };
};

export const removeOutbox = (userId: string, requestId: string): boolean => {
  const next = readOutbox(userId).filter((item) => item.requestId !== requestId);
  return writeJson(outboxKey(userId), next);
};

// ---------------------------------------------------------------- 名称忽略记忆

/**
 * 同一个名称被连续忽略 3 次后，当天不再提示（PRD 13 风险 4）。
 * 按日期分桶，第二天重新开始计数。
 */
export const readIgnoreCounts = (dateKey: string): Record<string, number> =>
  readJson<Record<string, number>>(`${IGNORE_PREFIX}${dateKey}`, {});

export const bumpIgnoreCount = (dateKey: string, name: string): void => {
  const counts = readIgnoreCounts(dateKey);
  counts[name] = (counts[name] || 0) + 1;
  writeJson(`${IGNORE_PREFIX}${dateKey}`, counts);
};

export const todayKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`;
};
