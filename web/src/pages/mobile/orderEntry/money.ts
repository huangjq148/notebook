import type Decimal from 'decimal.js';
import type { Row } from './types';
import { formatAmount, orderAmount, orderProfit, orderTotal, toDecimal } from '@/utils/orderMoney';

export { formatAmount, orderAmount, orderProfit, toDecimal } from '@/utils/orderMoney';

/** 带符号金额：+¥9.00 / −¥5.00 */
export const formatSigned = (value: Decimal): string => {
  const sign = value.isNegative() ? '−' : '+';
  return `${sign}¥${formatAmount(value.abs())}`;
};

export const rowAmount = orderAmount;
export const rowProfit = orderProfit;

export type Summary = {
  count: number;
  pieces: string;
  amount: string;
  profit: string;
  profitValue: Decimal;
};

/** 吸底合计 / 首页汇总共用 */
export const summarize = (rows: Pick<Row, 'sellPrice' | 'buyPrice' | 'number' | 'otherCost'>[]): Summary => {
  let pieces = toDecimal(0);
  let profit = toDecimal(0);
  rows.forEach((row) => {
    pieces = pieces.plus(toDecimal(row.number));
    profit = profit.plus(rowProfit(row));
  });
  // 件数允许小数（如按斤卖），最多 4 位，去掉无意义的尾部 0
  const piecesText = pieces.toFixed(4).replace(/\.?0+$/, '') || '0';
  return {
    count: rows.length,
    pieces: piecesText,
    amount: formatAmount(orderTotal(rows)),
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
