// 图标全部内联 SVG：局域网环境可能断网，不能依赖图标字体或外部资源
type IconProps = { size?: number; className?: string };

export const BackIcon = ({ size = 20, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const DraftIcon = ({ size = 21, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 4h11l4 4v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />
    <path d="M9 4v6h8V4" />
    <path d="M8 14h8" />
    <path d="M8 17.5h5" />
  </svg>
);

export const SearchIcon = ({ size = 15, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.1}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5L21 21" />
  </svg>
);

export const CalendarIcon = ({ size = 17, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </svg>
);

export const PlusIcon = ({ size = 16, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** 回到顶部 */
export const ArrowUpIcon = ({ size = 18, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.1}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 19V6" />
    <path d="M6 12l6-6 6 6" />
  </svg>
);

/** 切换到电脑版：显示器轮廓 */
export const DesktopIcon = ({ size = 15, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.5" y="4" width="19" height="13" rx="2.5" />
    <path d="M9 21h6M12 17v4" />
  </svg>
);

/** 导出图片：方框 + 上箭头 */
export const ExportIcon = ({ size = 21, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 15V3.5" />
    <path d="M8 7l4-4 4 4" />
    <path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
  </svg>
);

/** 勾选态（选择导出时用） */
export const CheckIcon = ({ size = 12, className }: IconProps) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={3}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7" />
  </svg>
);

/** 首页空态插画：一张纸单 + 加号 */
export const EmptyOrderIcon = () => (
  <svg width="76" height="76" viewBox="0 0 76 76" fill="none" aria-hidden="true">
    <rect x="14" y="9" width="42" height="56" rx="4" stroke="#D9DCE1" strokeWidth="1.6" />
    <path d="M23 24h24M23 34h24M23 44h15" stroke="#E5E6EB" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="55" cy="55" r="15" fill="#FFFFFF" stroke="#1E3A5F" strokeWidth="1.6" />
    <path d="M55 49v12M49 55h12" stroke="#1E3A5F" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/** 连接失败时的提示插画：断开的信号 */
export const OfflineIcon = () => (
  <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <circle cx="32" cy="32" r="30" stroke="#E5E6EB" strokeWidth="1.4" />
    <path d="M18 26a20 20 0 0113-6" stroke="#86909C" strokeWidth="2" strokeLinecap="round" />
    <path d="M20 46l24-24" stroke="#A83A2C" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M25 33a10 10 0 017-3" stroke="#86909C" strokeWidth="2" strokeLinecap="round" />
    <circle cx="32" cy="43" r="2.2" fill="#86909C" />
  </svg>
);
