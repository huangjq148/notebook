import { TABLE_HEADERS, drawTableImage } from '@/utils/tableImage';
import Decimal from 'decimal.js';
import { formatAmount, orderAmount, toDecimal } from './money';
import type { MobileOrder } from './types';

/**
 * 订单图片：和电脑端「生成图片」完全一样的一张朴素表格
 * —— 品名 / 日期 / 单价 / 数量 / 总金额，末行汇总。
 * 绘制共用 `utils/tableImage`，白底 + 1px 灰网格，不做卡片、标题、页脚。
 *
 * 唯一的口径差异在数据侧（不是样式）：「总金额」沿用移动端 orderAmount
 * = 售价 × 数量 + 其他费用，和列表、详情页显示的金额一致。
 */

/** 超过这个条数就截断，避免 canvas 触到浏览器尺寸上限导致整张空白 */
export const MAX_EXPORT_ROWS = 150;

const formatQty = (value?: string | null): string => {
  const text = toDecimal(value).toFixed(4).replace(/\.?0+$/, '');
  return text || '0';
};

const dayOf = (order: MobileOrder): string => (order.orderTime || order.createTime || '').slice(0, 10);

export const buildTableRows = (orders: MobileOrder[]): (string | number)[][] => {
  // 第一行必须是表头：drawTableImage 按 rows[0] 当表头、末行当汇总
  const rows: (string | number)[][] = [
    TABLE_HEADERS,
    ...orders.map((order) => [
      order.name || '—',
      dayOf(order),
      formatAmount(order.sellPrice),
      formatQty(order.number),
      formatAmount(orderAmount(order)),
    ]),
  ];

  const total = orders.reduce((sum, order) => sum.plus(orderAmount(order)), new Decimal(0));
  rows.push(['汇总', '', '', '', formatAmount(total.toFixed(2))]);
  return rows;
};

export const renderOrderImage = (orders: MobileOrder[]): HTMLCanvasElement => {
  const canvas = drawTableImage(buildTableRows(orders.slice(0, MAX_EXPORT_ROWS)));
  if (!canvas) throw new Error('当前浏览器不支持生成图片');
  return canvas;
};

export const canvasToBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('生成图片失败'));
    }, 'image/png');
  });

export const buildOrderImageBlob = async (orders: MobileOrder[]): Promise<Blob> => {
  if (!orders.length) throw new Error('没有可导出的订单');
  return canvasToBlob(renderOrderImage(orders));
};

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * 保存路径按平台能力降级：
 * 1. 能分享文件（iOS Safari / Android Chrome）→ 走系统面板，「存储图像 / 保存到相册」；
 * 2. 否则用 a[download]（桌面、Android）；
 * 3. iOS 不支持 download 时点击只会打开图片，页面会提示长按保存。
 */
export const saveImage = async (blob: Blob, filename: string): Promise<SaveResult> => {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };

  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: '订单清单' });
      return 'shared';
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'cancelled';
      // 分享失败（比如被系统限制）继续走下载
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
};
