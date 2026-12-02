import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './Overlay.module.less';

// 录入页全程不用 antd 的 Modal / Drawer（PRD 4.1）：任何「点开才能填」的面板
// 在 20 条的批量下都会被放大成灾难。这里只提供两种轻量反馈：
// 底部软提示（toast）与底部确认条（sheet，仅用于「确认新建名称 / 删除」这类不可逆动作）。

export const useToast = () => {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const show = useCallback((message: string, duration = 1800) => {
    setText(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setText(null), duration);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { text, show };
};

export const Toast = ({ text }: { text: string | null }) => {
  if (!text) return null;
  return (
    <div className={styles.toast} role="status" aria-live="polite">
      {text}
    </div>
  );
};

type SheetProps = {
  open: boolean;
  title?: string;
  description?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm?: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
};

export const Sheet = ({
  open,
  title,
  description,
  confirmText = '确定',
  cancelText = '取消',
  danger,
  loading,
  onConfirm,
  onCancel,
  children,
}: SheetProps) => {
  if (!open) return null;
  return (
    <div className={styles.mask} role="presentation" onClick={onCancel}>
      <div className={styles.sheet} role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        {title ? <h3 className={styles.sheetTitle}>{title}</h3> : null}
        {description ? <div className={styles.sheetDesc}>{description}</div> : null}
        {children}
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} onClick={onCancel}>
            {cancelText}
          </button>
          <button
            type="button"
            className={`${styles.confirm} ${danger ? styles.danger : ''}`}
            disabled={loading}
            onClick={onConfirm}
          >
            {loading ? '处理中…' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
