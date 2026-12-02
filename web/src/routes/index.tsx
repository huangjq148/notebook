import BasicLayout from '@/layout';
import LoginPage from '@/pages/login';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import modules from './modules';
import { generateMenuKeys } from './utils';
import lazyLoad from './utils/lazyLoad';
import { Router } from '@/global';

export const routes: Router[] = [
  {
    path: '/login',
    element: <LoginPage />,
    hideInMenu: true,
  },
  {
    path: '/setting',
    element: <BasicLayout />,
    hideInMenu: true,
    children: [
      {
        path: 'data-transfer',
        element: lazyLoad('@/pages/setting/dataTransfer'),
      },
      {
        path: 'data-sync',
        element: lazyLoad('@/pages/setting/dataSync'),
      },
    ],
  },
  // 移动端订单（PRD v1.5）：四个页面，一个核心。都不进桌面端布局与菜单。
  {
    path: '/mobile/orders',
    element: lazyLoad('@/pages/mobile/myOrders'),
    hideInMenu: true,
  },
  {
    path: '/mobile/orders/new',
    element: lazyLoad('@/pages/mobile/orderEntry'),
    hideInMenu: true,
  },
  {
    path: '/mobile/orders/drafts',
    element: lazyLoad('@/pages/mobile/orderDrafts'),
    hideInMenu: true,
  },
  {
    path: '/mobile/orders/detail/:id',
    element: lazyLoad('@/pages/mobile/orderDetail'),
    hideInMenu: true,
  },
  {
    path: '/',
    element: <BasicLayout />,
    children: modules,
  },
  {
    path: '/',
    element: <Navigate to="/login" />,
  },
];

export default createBrowserRouter(generateMenuKeys(routes));
