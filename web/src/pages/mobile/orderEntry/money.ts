import Decimal from 'decimal.js';
import type { MobileOrder, Row } from './types';

// 金额一律走 decimal.js，口径与后端 /order/batch、桌面端 batchOrder 一致：
// 合计 = Σ(售价×数量 + 其他费用)，毛利 = Σ((售价−进价)×数量 − 其他费用)

export const toDecimal = (value?: string | number | null): Decimal => {
  if (value === undefined || value === null || value === '') {
    return new Decimal(0);
  }
  const num = Number(value);
  return Number.isFinite(num) ? new Decimal(num) : new Decimal(0);
};

/** 两位小数，千分位分组：1,286.00 */
export const formatAmount = (value?: string | number | Decimal | null): string => {
  const fixed = (Decimal.isDecimal(value) ? value : toDecimal(value)).toFixed(2);
  const [integer, decimal] = fixed.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${grouped}.${decimal}`;
};

/** 带符号金额：+¥9.00 / −¥5.00（负号用减号，避免和连字符混淆） */
export const formatSigned = (value: Decimal): string => {
  const sign = value.isNegative() ? '−' : '+';
  return `${sign}¥${formatAmount(value.abs().toFixed(2))}`;
};

/** 行金额：售价 × 数量 + 其他费用 */
export const rowAmount = (row: Pick<Row, 'sellPrice' | 'number' | 'otherCost'>): Decimal =>
  toDecimal(row.sellPrice).mul(toDecimal(row.number)).plus(toDecimal(row.otherCost));

/** 行毛利：(售价 − 进价) × 数量 − 其他费用 */
export const rowProfit = (row: Pick<Row, 'buyPrice' | 'sellPrice' | 'number' | 'otherCost'>): Decimal =>
  toDecimal(row.sellPrice).minus(toDecimal(row.buyPrice)).mul(toDecimal(row.number)).minus(toDecimal(row.otherCost));

/** 订单毛利（已落库的记录） */
export const orderProfit = (order: MobileOrder): Decimal =>
  toDecimal(order.sellPrice).minus(toDecimal(order.buyPrice)).mul(toDecimal(order.number)).minus(toDecimal(order.otherCost));

/** 订单金额（已落库的记录） */
export const orderAmount = (order: MobileOrder): Decimal =>
  toDecimal(order.sellPrice).mul(toDecimal(order.number)).plus(toDecimal(order.otherCost));

export type Summary = {
  count: number;
  pieces: string;
  amount: string;
  profit: string;
  profitValue: Decimal;
};

/** 吸底合计 / 首页汇总共用 */
export const summarize = (rows: Pick<Row, 'sellPrice' | 'buyPrice' | 'number' | 'otherCost'>[]): Summary => {
  let pieces = new Decimal(0);
  let amount = new Decimal(0);
  let profit = new Decimal(0);
  rows.forEach((row) => {
    pieces = pieces.plus(toDecimal(row.number));
    amount = amount.plus(rowAmount(row));
    profit = profit.plus(rowProfit(row));
  });
  // 件数允许小数（如按斤卖），最多 4 位，去掉无意义的尾部 0
  const piecesText = pieces.toFixed(4).replace(/\.?0+$/, '') || '0';
  return {
    count: rows.length,
    pieces: piecesText,
    amount: formatAmount(amount.toFixed(2)),
    profit: formatAmount(profit.abs().toFixed(2)),
    profitValue: profit,
  };
};

/** 数字输入清洗：只留数字与一个小数点，最多 4 位小数（PRD 第 7 节） */
export const sanitizeDecimal = (raw: string): string => {
  let value = raw.replace(/[^\d.]/g, '');
  const firstDot = value.indexOf('.');
  if (firstDot >= 0) {
    value = `${value.slice(0, firstDot + 1)}${value.slice(firstDot + 1).replace(/\./g, '')}`;
  }
  if (value.startsWith('.')) {
    value = `0${value}`;
  }
  const [, decimal] = value.split('.');
  if (decimal && decimal.length > 4) {
    return `${value.slice(0, value.indexOf('.') + 5)}`;
  }
  return value;
};

/** 金额是否合法：空、负数、超过 4 位小数都算不合法 */
export const isAmountValid = (value: string): boolean => {
  if (value === '' || value === '.') return false;
  if (!/^\d+(\.\d{1,4})?$/.test(value)) return false;
  return true;
};
