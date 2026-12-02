import { Order } from '@/global';
import type { BatchOrderInput } from '@/services/order';

/** 后端返回的订单里自带 otherCost，但桌面端全局类型未声明，这里补一层 */
export type MobileOrder = Order & {
  otherCost?: string | null;
};

/**
 * 录入页一行 = 一条订单明细。
 * 客户姓名不在这里：一次录入就是一个客户，姓名挂在 EntryState / 草稿上，
 * 提交时才复制到每一条（后端 batch 接口仍是每条带 contact）。
 */
export type Row = {
  /** 前端本地唯一标识，只用于渲染与焦点定位，不提交 */
  key: string;
  name: string;
  buyPrice: string;
  sellPrice: string;
  number: string;
  otherCost: string;
  /** 价格带出提示（如 11-28），用户改过任一价格后清空 */
  priceHint?: string;
};

/** 本地草稿：一份草稿 = 一次未完成的录入（同一客户的一批明细） */
export type DraftRecord = {
  id: string;
  /** 本次录入的客户姓名，提交时写到每一条明细上 */
  contact: string;
  /** 订单日期 YYYY-MM-DD */
  date: string;
  rows: Row[];
  updatedAt: number;
};

/** 离线待同步批次：沿用原 requestId，联网后原样重提 */
export type OutboxBatch = {
  requestId: string;
  date: string;
  orders: BatchOrderInput[];
  createdAt: number;
};

/** 产品最近一次成交价（GET /order/products/recent） */
export type RecentProduct = {
  name: string;
  buyPrice: string;
  sellPrice: string;
  number: string;
  otherCost: string;
  lastOrderTime: string;
};

/** 联系人最近一次下单时间（GET /order/contacts/recent） */
export type RecentContact = {
  name: string;
  lastOrderTime: string;
};

/** 联想浮层的一项 */
export type NameOption = {
  name: string;
  /** 右侧微标签，如「3 天前」「上次 11-28」 */
  hint?: string;
  /** 用于包含匹配时把多出的部分淡化显示 */
  highlight?: string;
};

/** 名称相似度判定结果（PRD 6.2.8） */
export type NameSimilarity = {
  type: 'same' | 'pinyin' | 'near' | 'none';
  target?: string;
};

/** 首页汇总口径 */
export type SummaryInfo = {
  orderCount: string;
  number: string;
  sellMoney: string;
  buyMoney: string;
  otherCost: string;
};
