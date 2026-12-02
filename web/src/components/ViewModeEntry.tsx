import { useEffect } from 'react';
import router from '@/routes';
import { applyViewQueryOverride, getViewMode, isMobileOrderPath, shouldUseMobileView, syncViewportMeta } from '@/utils/device';

/**
 * 视图兜底，也是「根路径落地页」的唯一决策点。
 *
 * 为什么不让根路由自己 Navigate：根路由渲染时算出的目标可能已经过期
 * （?view=mobile 要等 effect 才写进偏好），两个 effect 会互相把对方跳回去。
 * 收敛到这一处，顺序才是确定的。
 *
 * 三条规则：
 * - /login 不拦，登录后由登录页按设备分发；
 * - 明确选了电脑版（mode=pc）就只处理根路径，其余地址一律放行，否则「切换到电脑版」会被弹回；
 * - 其余情况手机上收敛到移动端订单页，用 replace 避免返回键在两端来回弹。
 */
const ViewModeEntry = () => {
  useEffect(() => {
    applyViewQueryOverride();

    const redirect = () => {
      const { pathname, search } = router.state.location;
      // 两端视口宽度不同，每次路由变化都对齐一次，切回来才能恢复 device-width
      syncViewportMeta();
      if (pathname === '/login') {
        return;
      }

      const mobile = shouldUseMobileView();

      if (pathname === '/') {
        router.navigate(mobile ? '/mobile/orders' : '/overview', { replace: true });
        return;
      }

      // 用户明确选了电脑版：除了根路径，其他地址都别抢方向
      if (!mobile || getViewMode() === 'pc') {
        return;
      }

      if (!isMobileOrderPath(pathname)) {
        router.navigate(`/mobile/orders${search}`, { replace: true });
      }
    };

    redirect();
    return router.subscribe(redirect);
  }, []);

  return null;
};

export default ViewModeEntry;
