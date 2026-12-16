import { buildOrderSheet } from '@/utils/orderSheet';
import { drawTableImage } from '@/utils/tableImage';
import type { MobileOrder } from './types';

/** 超过此条数时限制图片高度，避免超出浏览器画布容量。 */
export const MAX_EXPORT_ROWS = 150;

export const renderOrderImage = (orders: MobileOrder[]): HTMLCanvasElement => {
  const canvas = drawTableImage(buildOrderSheet(orders.slice(0, MAX_EXPORT_ROWS)));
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
