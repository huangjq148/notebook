import { message } from 'antd';
import type { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import axios from 'axios';
import { clearActiveSession, getAccessToken } from './auth';

// axios 配置及拦截器
axios.defaults.timeout = 30000;

// 指定请求地址（前后端同域，统一走 /api）
axios.defaults.baseURL = '/api';

// 添加请求拦截器
axios.interceptors.request.use(
  (config: any) => {
    const token = getAccessToken();
    // 获取用户token，用于校验
    if (token) {
      // @ts-ignore
      config.headers.Authorization = `Bearer ${token}`;
    }

    // 指定 axios 请求类型
    // @ts-ignore
    config.headers['Content-Type'] = 'application/json;charset=utf-8';

    return config;
  },
  (error: AxiosError) => Promise.reject(error),
);

// 添加响应拦截器，拦截登录过期或者没有权限

axios.interceptors.response.use(
  (response: AxiosResponse<any>) => {
    if (response.data.status === 'success') {
      return Promise.resolve(response.data);
    }

    message.error(response.data.message);
    return Promise.reject(new Error(response.data.message));
  },
  async (
    error: AxiosError<{
      code: number;
      message: string;
    }>,
  ) => {
    if (error.response?.data?.code === 401 || error.response?.status === 401) {
      const token = getAccessToken();
      if (token && error.config?.headers.Authorization === `Bearer ${token}`) {
        clearActiveSession();
      }
      if (error?.response?.data?.message) {
        message.error(error?.response?.data?.message);
      } else {
        message.error('登录已过期，请重新登录');
      }
      if (location.pathname !== '/login') {
        window.location.href = '/login';
      }
    } else {
      message.error(error.response?.data?.message || '请求失败，请稍后重试');
    }
    return Promise.reject(error?.response?.data || error);
  },
);

// 统一发起请求的函数, 暂时只用来 mock
export default function request<T>(url: string, options?: AxiosRequestConfig) {
  if (options) {
    options.url = url;
  } else {
    options = {
      url,
    };
  }

  return axios.request<T>(options).then((res) => res.data);
}
