import classNames from 'classnames';
import styles from './FieldCell.module.less';

type FieldCellProps = {
  id: string;
  label: string;
  value: string;
  ariaLabel: string;
  inputMode?: 'decimal' | 'numeric' | 'text';
  /** 售价是视觉锚点：靛蓝 + 加粗，进价退回墨灰 */
  emphasize?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onEnter?: () => void;
};

/**
 * 一个字段格（设计 4.2 字段格规格）。
 * 默认只有极浅底色 + 描边，聚焦才浮出白底与靛蓝描边——否则一屏四五张卡会有
 * 二十个框，画面碎成格子布。数字左对齐：每格宽度不同，右对齐反而破坏纵向核对。
 */
const FieldCell = ({
  id,
  label,
  value,
  ariaLabel,
  inputMode = 'decimal',
  emphasize,
  invalid,
  onChange,
  onFocus,
  onBlur,
  onEnter,
}: FieldCellProps) => (
  <label
    className={classNames(styles.field, emphasize && styles.sell, invalid && styles.invalid)}
    htmlFor={id}
  >
    <span className={styles.label}>{label}</span>
    <input
      id={id}
      className={styles.input}
      value={value}
      inputMode={inputMode}
      enterKeyHint="next"
      aria-label={ariaLabel}
      onChange={(event) => onChange(event.target.value)}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onEnter?.();
        }
      }}
    />
  </label>
);

export default FieldCell;
