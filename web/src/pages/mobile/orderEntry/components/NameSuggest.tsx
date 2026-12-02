import classNames from 'classnames';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NameOption } from '../types';
import styles from './NameSuggest.module.less';

type NameSuggestProps = {
  options: NameOption[];
  keyword: string;
  activeIndex: number;
  /** 输入框：浮层以它为锚点定位（挂在 body 上，避免被卡片裁切） */
  anchorRef: RefObject<HTMLInputElement | null>;
  /** 姓名格较窄，浮层需要自己撑开宽度 */
  wide?: boolean;
  onPick: (name: string) => void;
};

/** 与输入框的间距、距视口边缘的最小留白 */
const GAP = 6;
const EDGE = 8;

type Position = { left: number; top: number; width: number };

/**
 * 联想浮层（设计 5.3）：focus 即出 5 条，按匹配质量排序。
 * 命中部分加深、多出的部分淡化——让用户一眼看出「我要的是这条长名字」。
 *
 * 浮层用 portal 挂到 body 上、按锚点输入框的视口坐标定位：
 * 卡片外层 `.shell` 为了左滑删除做了 `overflow: hidden`，普通绝对定位的
 * 浮层会被裁成半截压在价格格上；同时每张卡片都是 `z-index: 1` 的层叠上下文，
 * 浮层还会被下一张卡片盖住。挂到 body 后两个问题一起消失。
 */
const NameSuggest = ({ options, keyword, activeIndex, anchorRef, wide, onPick }: NameSuggestProps) => {
  const panelRef = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<Position | null>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return undefined;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      // 先定宽度再量高度：宽度不同换行数不同，量出来的高度才准
      panel.style.width = `${rect.width}px`;
      const height = panel.offsetHeight;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth;

      // 下方放不下、上方放得下就翻到输入框上面：最后一行的联想列表常常贴着键盘
      const openUp = rect.bottom + GAP + height > viewportHeight - EDGE && rect.top - GAP - height > EDGE;
      const top = openUp ? rect.top - GAP - height : rect.bottom + GAP;
      const left = Math.min(Math.max(EDGE, rect.left), Math.max(EDGE, viewportWidth - EDGE - rect.width));
      const next: Position = { left, top, width: rect.width };

      // 滚动事件很密：值没变时返回原对象，React 会跳过重渲染
      setPos((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.width === next.width ? prev : next,
      );
    };

    place();
    // 选项增减会改变浮层高度，用它兜住所有「锚点没动但高度变了」的情况
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    window.addEventListener('resize', place);
    // 页面滚动发生在内层容器里，只有捕获阶段才能在 window 上收到
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
    };
  }, [anchorRef]);

  if (!options.length) return null;
  const query = keyword.trim();

  return createPortal(
    <ul
      ref={panelRef}
      className={`${styles.panel} ${wide ? styles.wide : ''}`}
      role="listbox"
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        width: pos?.width,
        // 首帧先量高度再显示，避免在左上角闪一下
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      {options.map((option, index) => {
        const matched = query && option.name.startsWith(query) ? query : '';
        const rest = matched ? option.name.slice(matched.length) : option.name;
        return (
          <li key={option.name}>
            <button
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              className={classNames(styles.item, index === activeIndex && styles.active)}
              // 用 pointerdown 抢在 input 的 blur 之前，否则浮层先关掉、点击落空
              onPointerDown={(event) => {
                event.preventDefault();
                onPick(option.name);
              }}
            >
              <span className={styles.name}>
                {matched ? <b>{matched}</b> : null}
                <span className={matched ? styles.rest : undefined}>{rest}</span>
              </span>
              {option.hint ? <span className={styles.hint}>{option.hint}</span> : null}
            </button>
          </li>
        );
      })}
    </ul>,
    document.body,
  );
};

export default NameSuggest;
