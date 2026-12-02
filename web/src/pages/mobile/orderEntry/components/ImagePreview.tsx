import { useState } from 'react';
import styles from './ImagePreview.module.less';

type ImagePreviewProps = {
  open: boolean;
  url: string;
  count: number;
  saving?: boolean;
  onClose: () => void;
  onSave: () => void;
};

/**
 * 生成图片后的全屏预览。
 * 移动端没有「下载文件夹」，最可靠的保存方式是长按图片存进相册，
 * 所以这里把图铺满、并明确写出这一步，而不是丢一个 a[download] 了事。
 *
 * 表格图横纵比约 1:2，默认按宽度铺满（数字看得清、上下滑动），
 * 点一下切成「整张一屏」看总览。
 */
const ImagePreview = ({ open, url, count, saving, onClose, onSave }: ImagePreviewProps) => {
  const [whole, setWhole] = useState(false);

  if (!open || !url) return null;

  return (
    <div className={styles.mask} role="dialog" aria-modal="true" aria-label="订单图片预览">
      <div className={styles.head}>
        <span className={styles.title}>订单图片 · {count} 单</span>
        <button type="button" className={styles.close} aria-label="关闭" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className={styles.stage} onClick={onClose}>
        <img
          className={`${styles.image} ${whole ? styles.imageWhole : ''}`}
          src={url}
          alt="订单清单图片"
          onClick={(event) => {
            event.stopPropagation();
            setWhole((value) => !value);
          }}
        />
      </div>

      <div className={styles.foot}>
        <p className={styles.hint}>
          {whole ? '长按图片可保存到相册，点图片看细节' : '长按图片可保存到相册，点图片看整张'}
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={onClose}>
            关闭
          </button>
          <button type="button" className={styles.primary} disabled={saving} onClick={onSave}>
            {saving ? '保存中…' : '保存图片'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ImagePreview;
