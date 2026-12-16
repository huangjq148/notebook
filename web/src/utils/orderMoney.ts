import Decimal from 'decimal.js';

const OrderDecimal = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });

type OrderAmounts = {
  buyPrice?: string | null;
  sellPrice?: string | null;
  number?: string | null;
  otherCost?: string | null;
};

export const toDecimal = (value?: string | number | null): Decimal => {
  // 历史订单的数字字段可能带有尾随字符，按 MySQL 的数值转换保留可解析的前缀。
  const prefix = String(value ?? '')
    .trim()
    .match(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i)?.[0];
  if (!prefix) return new OrderDecimal(0);
  const amount = new OrderDecimal(prefix);
  return amount.isFinite() ? amount : new OrderDecimal(0);
};

export const formatAmount = (value?: string | number | Decimal | null): string => {
  const [integer, decimal] = (Decimal.isDecimal(value) ? value : toDecimal(value)).toFixed(2).split('.');
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`;
};

export const formatQuantity = (value?: string | null): string =>
  toDecimal(value)
    .toFixed()
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');

export const orderAmount = (row: OrderAmounts): Decimal =>
  toDecimal(row.sellPrice).mul(toDecimal(row.number)).plus(toDecimal(row.otherCost)).toDecimalPlaces(2);

export const orderProfit = (row: OrderAmounts): Decimal =>
  toDecimal(row.sellPrice)
    .minus(toDecimal(row.buyPrice))
    .mul(toDecimal(row.number))
    .minus(toDecimal(row.otherCost))
    .toDecimalPlaces(2);

export const orderTotal = (rows: OrderAmounts[]): Decimal =>
  rows.reduce((total, row) => total.plus(orderAmount(row)), toDecimal(0));
