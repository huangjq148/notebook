import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Order } from '@/global';
import { formatQuantity, orderProfit, orderTotal } from './orderMoney';
import { buildOrderCopyText, buildOrderSheet } from './orderSheet';

const order: Order = {
  name: '商品',
  contact: '客户',
  buyPrice: '2',
  sellPrice: '8.23',
  number: '1.5',
  otherCost: '2',
  orderTime: '2026-12-09',
  stockId: 0,
  status: '1',
  createUser: '7',
  updateUser: '',
  createTime: '',
  updateTime: '',
};

test('账单图片、复制文本和已选金额使用相同的逐行舍入', () => {
  const orders = [order, { ...order, sellPrice: '0.005', number: '1', otherCost: null }];
  const sheet = buildOrderSheet(orders);
  assert.deepEqual(sheet[1], ['商品', '2026-12-09', '8.23', '1.5', '2', '14.35']);
  assert.equal(sheet[2][5], '0.01');
  assert.equal(sheet[3][5], '14.36');
  assert.match(buildOrderCopyText(orders), /含费用合计：14\.36$/);
  assert.equal(orderTotal(orders).toFixed(2), '14.36');
  assert.equal(orderProfit(order).toFixed(2), '7.35');
});

test('允许历史订单的空费用并保留数量精度', () => {
  assert.equal(formatQuantity('20.0120'), '20.012');
  assert.equal(formatQuantity('20'), '20');
  assert.equal(formatQuantity('0010.0000'), '10');
  assert.equal(formatQuantity(''), '0');
});

test('历史数量带尾随字符时，图片和复制文本保留可解析的数量前缀', () => {
  const orders = [
    { ...order, number: '1.5’' },
    { ...order, number: '2,5' },
    { ...order, number: '3..5' },
  ];
  const sheet = buildOrderSheet(orders);
  assert.deepEqual(
    sheet.slice(1, 4).map((row) => row[3]),
    ['1.5', '2', '3'],
  );
  assert.equal(sheet[4][5], '59.50');
  assert.match(buildOrderCopyText(orders), /含费用合计：59\.50$/);
});
