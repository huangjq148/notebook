import dayjs from 'dayjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_EXPORT_ROWS, buildOrderImageBlob, saveImage } from './exportImage';
import type { MobileOrder } from './types';

type PreviewState = { url: string; blob: Blob; count: number };

/**
 * 生成 → 预览 → 保存 的完整流程，首页（多选）和详情页（单条）共用。
 * 提示文案走调用方现成的 toast，避免一个页面挂两个 Toast 互相盖住。
 */
export const useImageExport = (showToast: (text: string) => void) => {
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const urlRef = useRef('');

  const release = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = '';
    }
  }, []);

  useEffect(() => release, [release]);

  const open = useCallback(
    async (orders: MobileOrder[]) => {
      if (!orders.length) {
        showToast('先选择要导出的订单');
        return;
      }
      setBusy(true);
      try {
        // 图片里不再写「仅显示前 N 条」这类页脚，截断改由提示告知
        if (orders.length > MAX_EXPORT_ROWS) {
          showToast(`最多导出 ${MAX_EXPORT_ROWS} 条，已取前 ${MAX_EXPORT_ROWS} 条`);
        }
        const blob = await buildOrderImageBlob(orders);
        release();
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        setPreview({ url, blob, count: Math.min(orders.length, MAX_EXPORT_ROWS) });
      } catch {
        showToast('生成图片失败，请重试');
      } finally {
        setBusy(false);
      }
    },
    [release, showToast],
  );

  const close = useCallback(() => {
    release();
    setPreview(null);
  }, [release]);

  const save = useCallback(async () => {
    if (!preview) return;
    setSaving(true);
    try {
      const result = await saveImage(preview.blob, `订单_${dayjs().format('YYYYMMDD_HHmm')}.png`);
      if (result === 'shared') showToast('已保存');
      else if (result === 'downloaded') showToast('已保存到下载目录');
      else if (result === 'cancelled') return;
      else showToast('长按图片可保存到相册');
    } catch {
      showToast('保存失败，可长按图片保存');
    } finally {
      setSaving(false);
    }
  }, [preview, showToast]);

  return { preview, busy, saving, open, close, save };
};
