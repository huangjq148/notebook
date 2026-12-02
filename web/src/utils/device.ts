/**
 * 移动端 / 电脑版视图判定。
 *
 * 三档偏好：
 * - auto（默认）：按设备 UA 走，手机进移动端，电脑进 PC 端
 * - mobile：用户强制移动版（PC 上也能看移动端）
 * - pc：用户强制电脑版（手机上点「电脑版」后写入，避免被自动跳回移动端）
 *
 * 强制偏好只存 localStorage，属于「这台设备的选择」，不跟随账号走，
 * 所以同一账号在手机和电脑上可以各看各的。
 */
export type ViewMode = 'auto' | 'mobile' | 'pc';

const VIEW_MODE_KEY = 'app-view-mode';

/** 是否为移动设备（iPadOS 13+ 会伪装成 macOS，用触点数兜底） */
export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPod|iPad|Windows Phone|HarmonyOS|Mobile|MicroMessenger/i.test(ua)) {
    return true;
  }
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

export function getViewMode(): ViewMode {
  if (typeof window === 'undefined') {
    return 'auto';
  }
  const saved = window.localStorage.getItem(VIEW_MODE_KEY);
  return saved === 'mobile' || saved === 'pc' ? saved : 'auto';
}

export function setViewMode(mode: ViewMode) {
  if (typeof window === 'undefined') {
    return;
  }
  if (mode === 'auto') {
    window.localStorage.removeItem(VIEW_MODE_KEY);
    return;
  }
  window.localStorage.setItem(VIEW_MODE_KEY, mode);
}

/** 当前应该以移动端还是电脑版呈现 */
export function shouldUseMobileView(): boolean {
  const mode = getViewMode();
  if (mode === 'mobile') {
    return true;
  }
  if (mode === 'pc') {
    return false;
  }
  return isMobileDevice();
}

/** 登录后 / 访问根路径时的默认落地页 */
export function resolveHomePath(): string {
  return shouldUseMobileView() ? '/mobile/orders' : '/overview';
}

/**
 * 支持用 ?view=mobile / ?view=pc 临时切一版（也方便在电脑上调试移动端）。
 * 命中后写入偏好，刷新和跳转都保持该视图。
 */
export function applyViewQueryOverride(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const view = new URLSearchParams(window.location.search).get('view');
  if (view === 'mobile' || view === 'pc') {
    setViewMode(view);
  }
}

/** 是否是需要按设备决定视图的移动端订单页 */
export const isMobileOrderPath = (pathname: string) => pathname.startsWith('/mobile/orders');

/**
 * 手机上看电脑版时，把视口撑到桌面宽度（浏览器整体缩放），
 * 否则 PC 布局会被挤进 390px，侧边栏就吃掉半屏。
 * 移动端页面必须回到 device-width，不然卡片会按 1200px 排版。
 */
export function syncViewportMeta() {
  if (typeof document === 'undefined') {
    return;
  }
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    return;
  }
  const desktopOnPhone = getViewMode() === 'pc' && isMobileDevice();
  const next = desktopOnPhone ? 'width=1200' : 'width=device-width, initial-scale=1.0';
  if (meta.getAttribute('content') !== next) {
    meta.setAttribute('content', next);
  }
}
