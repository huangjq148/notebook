import React from 'react';
import { RouteObject } from 'react-router-dom';

declare type Router = RouteObject & {
  children?: Router[];
  label?: string;
  hideInMenu?: boolean;
  icon?: React.ReactNode;
  flatMenu?: boolean;
  key?: string;
  /** 可见/可访问所需角色；不填表示所有登录用户可用 */
  roles?: string[];
};

declare interface CreateInfo {
  createUser: string;
  updateUser: string;
  createTime: string;
  updateTime: string;
}

declare interface UserInfo extends CreateInfo {
  id: string;
  realname?: string;
  // 账号用户名
  username?: string;
}

declare interface Product extends CreateInfo {
  id?: number;
  name: string;
  buyPrice: string;
  sellPrice: string;
}

declare interface Order extends CreateInfo {
  id?: number;
  name: string;
  contact: string;
  address?: string | null;
  phone?: string | null;
  buyPrice: string;
  sellPrice: string;
  number: string;
  otherCost?: string | null;
  remark?: string | null;
  status: string;
  stockId: number;
  orderTime: string;
}

declare interface Contact extends CreateInfo {
  id?: string;
  realname: string;
  phone?: string | null;
  address?: string | null;
}
declare interface Stock extends CreateInfo {
  id?: number;
  name: string;
  buyPrice: string;
  sellPrice: string;
  number: number;
}

declare interface StudentWork extends CreateInfo {
  id?: number;
  date: string;
  content: string;
}
