import classNames from 'classnames';
import { memo, useRef, useState } from 'react';
import { formatSigned, rowProfit, sanitizeDecimal } from '../money';
import type { NameOption, Row } from '../types';
import FieldCell from './FieldCell';
import NameSuggest from './NameSuggest';
import styles from './OrderCard.module.less';

export type RowField = 'name' | 'buyPrice' | 'sellPrice' | 'number' | 'otherCost';

/** 卡下方的就地提示：校验错误或「疑似打错」。不弹层、不遮内容（设计 5.4） */
export type CardPrompt = {
  text: string;
  actionText?: string;
  onAction?: () => void;
  onIgnore?: () => void;
};

type OrderCardProps = {
  index: number;
  row: Row;
  total: number;
  error?: string;
  shake?: boolean;
  prompt?: CardPrompt;
  suggestField: RowField | null;
  suggestOptions: NameOption[];
  suggestKeyword: string;
  suggestActive: number;
  onPickSuggest: (name: string) => void;
  onChange: (rowKey: string, field: RowField, value: string) => void;
  onEnter: (rowKey: string, field: RowField) => void;
  onFocusField: (rowKey: string, field: RowField) => void;
  onBlurField: (rowKey: string, field: RowField) => void;
  onCopy: (rowKey: string) => void;
  onRemove: (rowKey: string) => void;
};

const MONEY_FIELDS: RowField[] = ['buyPrice', 'sellPrice', 'otherCost'];

/**
 * 一条明细 = 一张卡 = 5 个字段（品名 + 进价/售价/数量/其他）。
 * 客户姓名不在这里：一次录入只对应一个客户，姓名在页面顶部填一次。
 * 三行结构：行号 + 品名 + 行毛利 + ⋯ / 上次价格 / 四格数字，总高 94px。
 * 卡片永不展开、不弹层——任何「点开才能填」的设计在 20 条批量下都会被放大成灾难。
 */
const OrderCard = ({
  index,
  row,
  total,
  error,
  shake,
  prompt,
  suggestField,
  suggestOptions,
  suggestKeyword,
  suggestActive,
  onPickSuggest,
  onChange,
  onEnter,
  onFocusField,
  onBlurField,
  onCopy,
  onRemove,
}: OrderCardProps) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const touchStart = useRef<{ x: number; y: number; locked: boolean } | null>(null);
  // 联想浮层的锚点：浮层被 portal 到 body 上，靠这个输入框定位
  const productRef = useRef<HTMLInputElement>(null);
  const profit = rowProfit(row);
  const negative = profit.isNegative();
  const onlyOne = total <= 1;

  const idOf = (field: RowField) => `f-${row.key}-${field}`;

  const handleTouchStart = (event: React.TouchEvent) => {
    const point = event.touches[0];
    touchStart.current = { x: point.clientX, y: point.clientY, locked: false };
  };

  const handleTouchMove = (event: React.TouchEvent) => {
    const start = touchStart.current;
    if (!start) return;
    const point = event.touches[0];
    const deltaX = point.clientX - start.x;
    const deltaY = point.clientY - start.y;

    // 纵向滑动优先交给页面滚动，避免录单时误触删除
    if (!start.locked) {
      if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 8) {
        touchStart.current = null;
        return;
      }
      if (Math.abs(deltaX) > 10) start.locked = true;
    }
    if (deltaX < 0) {
      setOffset(Math.max(-84, deltaX));
    }
  };

  const handleTouchEnd = () => {
    if (!touchStart.current) return;
    touchStart.current = null;
    setOffset((value) => (value < -40 && !onlyOne ? -84 : 0));
  };

  return (
    <div className={styles.wrap}>
      <div className={classNames(styles.shell, shake && styles.shake, error && styles.error)}>
        <button
          type="button"
          className={styles.swipeDelete}
          disabled={onlyOne}
          aria-label="删除本行"
          onClick={() => {
            setOffset(0);
            if (!onlyOne) onRemove(row.key);
          }}
        >
          {onlyOne ? '仅剩一条' : '删除'}
        </button>

        <article
          className={styles.card}
          style={{ transform: `translateX(${offset}px)` }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className={styles.top}>
            <span className={styles.no} aria-hidden="true">
              {index}
            </span>
            <div className={styles.productWrap}>
              <input
                id={idOf('name')}
                ref={productRef}
                className={styles.product}
                value={row.name}
                placeholder="产品名"
                enterKeyHint="next"
                aria-label={`第${index}条 产品名`}
                onChange={(event) => onChange(row.key, 'name', event.target.value)}
                onFocus={() => onFocusField(row.key, 'name')}
                onBlur={() => onBlurField(row.key, 'name')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onEnter(row.key, 'name');
                  }
                }}
              />
              {suggestField === 'name' ? (
                <NameSuggest
                  options={suggestOptions}
                  keyword={suggestKeyword}
                  activeIndex={suggestActive}
                  anchorRef={productRef}
                  wide
                  onPick={onPickSuggest}
                />
              ) : null}
            </div>
            <span className={classNames(styles.profit, negative && styles.negative)} aria-label="行毛利">
              {formatSigned(profit)}
            </span>
            <button
              type="button"
              className={styles.more}
              aria-label="更多操作"
              onClick={() => setMenuOpen((value) => !value)}
            >
              ⋯
            </button>
          </div>

          {/* 没有历史价时整行不渲染：新产品不占一行空白，卡片更紧凑 */}
          {row.priceHint ? (
            <div className={styles.hintRow}>
              <span className={styles.priceHint}>上次 {row.priceHint}</span>
            </div>
          ) : null}

          <div className={styles.fields}>
            {MONEY_FIELDS.slice(0, 2).map((field) => (
              <FieldCell
                key={field}
                id={idOf(field)}
                label={field === 'buyPrice' ? '进价' : '售价'}
                value={row[field]}
                emphasize={field === 'sellPrice'}
                ariaLabel={`第${index}条 ${field === 'buyPrice' ? '进价' : '售价'}`}
                onChange={(value) => onChange(row.key, field, sanitizeDecimal(value))}
                onFocus={() => onFocusField(row.key, field)}
                onBlur={() => onBlurField(row.key, field)}
                onEnter={() => onEnter(row.key, field)}
              />
            ))}
            <FieldCell
              id={idOf('number')}
              label="数量"
              value={row.number}
              inputMode="decimal"
              ariaLabel={`第${index}条 数量`}
              onChange={(value) => onChange(row.key, 'number', sanitizeDecimal(value))}
              onFocus={() => onFocusField(row.key, 'number')}
              onBlur={() => onBlurField(row.key, 'number')}
              onEnter={() => onEnter(row.key, 'number')}
            />
            <FieldCell
              id={idOf('otherCost')}
              label="其他"
              value={row.otherCost}
              ariaLabel={`第${index}条 其他费用`}
              onChange={(value) => onChange(row.key, 'otherCost', sanitizeDecimal(value))}
              onFocus={() => onFocusField(row.key, 'otherCost')}
              onBlur={() => onBlurField(row.key, 'otherCost')}
              onEnter={() => onEnter(row.key, 'otherCost')}
            />
          </div>

          {menuOpen ? (
            <>
              <div className={styles.menuMask} role="presentation" onClick={() => setMenuOpen(false)} />
              <div className={styles.menu} role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onCopy(row.key);
                  }}
                >
                  复制本行
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuDanger}
                  disabled={onlyOne}
                  onClick={() => {
                    setMenuOpen(false);
                    onRemove(row.key);
                  }}
                >
                  {onlyOne ? '删除本行（仅剩一条）' : '删除本行'}
                </button>
              </div>
            </>
          ) : null}
        </article>
      </div>

      {error ? <div className={styles.errorText}>{error}</div> : null}

      {prompt ? (
        <div className={styles.prompt}>
          <span className={styles.promptText}>{prompt.text}</span>
          {prompt.actionText ? (
            <button type="button" className={styles.promptAction} onClick={prompt.onAction}>
              {prompt.actionText}
            </button>
          ) : null}
          <button type="button" className={styles.promptIgnore} onClick={prompt.onIgnore}>
            忽略
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default memo(OrderCard);
