import type { BatchOrderInput } from '@/services/order';
import type { Row } from './types';

/** 行 key：只用于 React 列表与焦点定位，不参与提交 */
export const createRowKey = (): string => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const createRow = (patch: Partial<Row> = {}): Row => ({
  key: createRowKey(),
  name: '',
  buyPrice: '',
  sellPrice: '',
  number: '1',
  otherCost: '0',
  ...patch,
});

/** 行里是否已经有用户输入（用于判断草稿是否值得落盘） */
export const hasContent = (row: Row): boolean => Boolean(row.name.trim() || row.buyPrice || row.sellPrice);

/** 这次录入是否还没开始：姓名空、且每一行都空 */
export const isBlankBatch = (rows: Row[], contact: string): boolean =>
  !contact.trim() && rows.every((row) => !hasContent(row));

/**
 * 转成 /order/batch 的请求体。
 * 姓名是整单唯一的：这里复制到每一条明细，后端仍按「一条订单一个客户」存。
 * 电话、地址、备注不再录入，固定传空串。
 */
export const buildBatchOrders = (rows: Row[], date: string, contact: string): BatchOrderInput[] => {
  const customer = contact.trim();
  return rows.map((row) => ({
    name: row.name.trim(),
    contact: customer,
    phone: '',
    address: '',
    remark: '',
    buyPrice: row.buyPrice || '0',
    sellPrice: row.sellPrice || '0',
    number: row.number || '0',
    otherCost: row.otherCost || '0',
    orderTime: date,
  }));
};

/** requestId：u{userId}-{yyyymmdd}-{16 位 base62}（PRD 6.4），失败重试不换 */
export const generateRequestId = (userId: string): string => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const now = new Date();
  const ymd = `${now.getFullYear()}${`${now.getMonth() + 1}`.padStart(2, '0')}${`${now.getDate()}`.padStart(2, '0')}`;
  let suffix = '';
  for (let i = 0; i < 16; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `u${userId || '0'}-${ymd}-${suffix}`;
};
