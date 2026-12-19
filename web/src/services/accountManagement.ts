import { request } from '@/utils';

export interface ManagedUser {
  id: number;
  username: string;
  realname: string;
  roles: string;
  disabled: boolean;
  hasProfile: boolean;
  isCurrent: boolean;
  lastActiveTime: string;
}

type Role = 'user' | 'admin';

export const listManagedUsers = () => request<ManagedUser[]>('/admin/users');

export const createManagedUser = (data: { username: string; realname: string; role: Role; password: string }) =>
  request('/admin/users', { method: 'POST', data });

export const updateManagedUser = (id: number, data: { realname?: string; role: Role; disabled: boolean }) =>
  request(`/admin/users/${id}`, { method: 'PATCH', data });

export const resetManagedUserPassword = (id: number, password: string) =>
  request(`/admin/users/${id}/password`, { method: 'PATCH', data: { password } });
