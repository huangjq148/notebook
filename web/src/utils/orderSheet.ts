import dayjs from 'dayjs';
import type { Order } from '@/global';
import { formatAmount, formatQuantity, orderAmount, orderTotal } from './orderMoney';
import { TABLE_HEADERS } from './tableImage';

export const buildOrderSheet = (orders: Order[]): string[][] => [
  TABLE_HEADERS,
  ...orders.map((order) => [
    order.name || '—',
    order.orderTime || order.createTime ? dayjs(order.orderTime || order.createTime).format('YYYY-MM-DD') : '—',
    formatQuantity(order.sellPrice),
    formatQuantity(order.number),
    formatQuantity(order.otherCost),
    formatAmount(orderAmount(order)),
  ]),
  ['汇总', '', '', '', '', formatAmount(orderTotal(orders))],
];

export const buildOrderCopyText = (orders: Order[]): string =>
  [
    ...orders.map((order) => {
      const quantity = formatQuantity(order.number);
      const price = formatQuantity(order.sellPrice);
      const fee = formatQuantity(order.otherCost);
      const calculation = [`${quantity} × ${price}`, fee === '0' ? '' : fee].filter(Boolean).join(' + ');
      const amount = formatAmount(orderAmount(order));
      return `${order.name}：${quantity === '1' && fee === '0' ? amount : `${calculation} = ${amount}`}`;
    }),
    `含费用合计：${formatAmount(orderTotal(orders))}`,
  ].join('\n');
