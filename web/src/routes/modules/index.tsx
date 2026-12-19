import {
  ContactsOutlined,
  DashboardOutlined,
  FileTextOutlined,
  OrderedListOutlined,
  ProductOutlined,
  StockOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { flattenMenu, generateMenuKeys } from '../utils';
import lazyLoad from '../utils/lazyLoad';
import AdminRoute from '@/components/AdminRoute';
import { Router } from '@/global';

const menuRoutes: Router[] = [
  {
    path: 'overview',
    label: '概览',
    icon: <DashboardOutlined />,
    element: lazyLoad('@/pages/overview'),
  },
  {
    path: 'orders',
    label: '订单汇总',
    icon: <OrderedListOutlined />,
    element: lazyLoad('@/pages/order'),
  },
  {
    path: 'product',
    label: '商品',
    icon: <ProductOutlined />,
    element: lazyLoad('@/pages/product'),
  },
  {
    path: 'stock',
    label: '库存',
    icon: <StockOutlined />,
    element: lazyLoad('@/pages/stock'),
  },
  {
    path: 'contact',
    label: '联系人',
    icon: <ContactsOutlined />,
    element: lazyLoad('@/pages/contact'),
  },
  // {
  //   path: 'speak',
  //   label: '说',
  //   icon: <ContactsOutlined />,
  //   element: lazyLoad('@/pages/speak'),
  // },
  // {
  //   path: 'alarm',
  //   label: '定时提醒',
  //   icon: <ContactsOutlined />,
  //   element: lazyLoad('@/pages/alarm'),
  // },
  // {
  //   path: 'student-work',
  //   label: '作业管理',
  //   icon: <ContactsOutlined />,
  //   children: [
  //     {
  //       path: 'manage',
  //       flatMenu: true,
  //       children: [
  //         {
  //           path: '',
  //           label: '作业列表',
  //           element: lazyLoad('@/pages/studentWork/manage'),
  //         },
  //         {
  //           path: ':id',
  //           label: '科目作业',
  //           hideInMenu: true,
  //           element: lazyLoad('@/pages/studentWork/manage/subjectWork'),
  //         },
  //       ],
  //     },
  //     {
  //       path: 'calculator-manage',
  //       flatMenu: true,
  //       children: [
  //         {
  //           path: 'list',
  //           label: '计算题',
  //           element: lazyLoad('@/pages/studentWork/calculatorManage'),
  //         },
  //         {
  //           path: 'create',
  //           label: '生成计算题',
  //           hideInMenu: true,
  //           element: lazyLoad('@/pages/studentWork/generateCalculator'),
  //         },
  //         {
  //           path: ':id',
  //           label: '计算题编辑',
  //           hideInMenu: true,
  //           element: lazyLoad('@/pages/studentWork/generateCalculator'),
  //         },
  //       ],
  //     },
  //   ],
  // },
  {
    path: 'users',
    label: '用户管理',
    icon: <TeamOutlined />,
    roles: ['admin'],
    element: <AdminRoute>{lazyLoad('@/pages/userManagement')}</AdminRoute>,
  },
  {
    path: 'operation-log',
    label: '操作日志',
    icon: <FileTextOutlined />,
    // 仅管理员可见/可进：菜单按 roles 过滤，直接访问 URL 由 AdminRoute 兜底显示 403
    roles: ['admin'],
    element: <AdminRoute>{lazyLoad('@/pages/operationLog')}</AdminRoute>,
  },
  // 根路径不做重定向：手机/电脑的落地页由 components/ViewModeEntry 统一决定，
  // 两个地方都跳会互相抢方向。
];

export const routeWithKey = flattenMenu(generateMenuKeys(menuRoutes));

export default menuRoutes;
