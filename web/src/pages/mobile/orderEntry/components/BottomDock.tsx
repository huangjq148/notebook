import type { Summary } from '../money';
import styles from './BottomDock.module.less';

type BottomDockProps = {
  summary: Summary;
  submitting: boolean;
  onSubmit: () => void;
};

/**
 * 吸底合计与提交（PRD 6.2.6）。
 * 提交按钮永不禁用：点不下去的按钮在手机上等于「我为什么点不了」，
 * 点下去之后滚到第一个出错的卡片并给出具体文案，比一个灰按钮有用得多。
 */
const BottomDock = ({ summary, submitting, onSubmit }: BottomDockProps) => {
  const negative = summary.profitValue.isNegative();

  return (
    <div className={styles.dock}>
      <div className={styles.left}>
        <div className={styles.line}>
          <b>{summary.count}</b> 条 · <b>{summary.pieces}</b> 件 · <span className={styles.amount}>¥{summary.amount}</span>
        </div>
        <div className={styles.profitLine}>
          毛利{' '}
          <span className={negative ? styles.negative : ''}>
            {negative ? '−' : ''}¥{summary.profit}
          </span>
        </div>
      </div>
      <button type="button" className={styles.submit} aria-busy={submitting} onClick={onSubmit}>
        {submitting ? '提交中' : '提交'}
      </button>
    </div>
  );
};

export default BottomDock;
