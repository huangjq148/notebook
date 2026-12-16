import { Order } from '@/global';
import type { PagedResult } from '@/hooks/useTable';
import request from '@/utils/request';

export const createOrder = (data: Order, requestId?: string) =>
  request<{ orderId: number; replayed: boolean } | null>('/order', {
    method: 'POST',
    data,
    headers: requestId ? { 'Idempotency-Key': requestId } : undefined,
  });

export type OrderStatistics = {
  buyMoney: string;
  sellMoney: string;
  number: string;
  otherCost: string;
  settlementMoney: string;
  profit: string;
  orderCount: string;
};

export const statistics = (conditions: Record<string, unknown>) => {
  return request<OrderStatistics>(`/order/statistics`, {
    method: 'GET',
    params: conditions,
  });
};

export const queryOrder = async (conditions: Record<string, unknown>): Promise<PagedResult<Order>> => {
  return request(`/order`, {
    method: 'GET',
    params: conditions,
  });
};

export const queryOrderById = async (id: number): Promise<Order> => {
  return request(`/order/${id}`, {
    method: 'GET',
  });
};

export const updateOrder = async (data: Order): Promise<void> => {
  return request(`/order/${data.id}`, {
    method: 'PATCH',
    data,
  });
};

export const deleteOrder = async (id: number): Promise<void> => {
  return request(`/order/${id}`, {
    method: 'DELETE',
  });
};

export const changeOrderStatus = async (id: number, status: string): Promise<void> => {
  return request(`/order/${id}/status/${status}`, {
    method: 'PATCH',
  });
};

export const revokeStockOrder = async (id: number): Promise<void> => {
  return request(`/order/revoke/stock/${id}`, {
    method: 'DELETE',
  });
};

export const queryContactsByOrders = async (): Promise<string[]> => {
  return request(`/order/contacts`, {
    method: 'Get',
  });
};

export const queryProductsByOrders = async (): Promise<string[]> => {
  return request(`/order/products`, {
    method: 'Get',
  });
};

export type RecentProductPrice = {
  name: string;
  buyPrice: string;
  sellPrice: string;
  number: string;
  otherCost: string;
  lastOrderTime: string;
};

/** 产品最近一次成交价，移动端「选完产品自动带价」的依赖 */
export const queryRecentProductPrices = async (): Promise<RecentProductPrice[]> => {
  return request(`/order/products/recent`, {
    method: 'Get',
  });
};

export type RecentContactItem = {
  name: string;
  lastOrderTime: string;
};

/** 联系人最近一次下单时间，用于联想列表按最近使用排序 */
export const queryRecentContacts = async (): Promise<RecentContactItem[]> => {
  return request(`/order/contacts/recent`, {
    method: 'Get',
  });
};

export type BatchOrderInput = Pick<Order, 'name' | 'contact' | 'buyPrice' | 'sellPrice' | 'number' | 'orderTime'> & {
  phone: string;
  address: string;
  remark: string;
  otherCost: string;
};

export const createOrderBatch = (requestId: string, orders: BatchOrderInput[]) =>
  request<{ orderIds: number[]; replayed: boolean }>('/order/batch', {
    method: 'POST',
    data: { requestId, orders },
  });
