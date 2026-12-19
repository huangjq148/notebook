import {
  createManagedUser,
  listManagedUsers,
  resetManagedUserPassword,
  updateManagedUser,
  type ManagedUser,
} from '@/services/accountManagement';
import { parseRoles } from '@/utils/auth';
import { Button, Card, Form, Input, Modal, Select, Space, Switch, Table, Tag, message } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';

type Editor = { mode: 'create' } | { mode: 'edit' | 'reset'; user: ManagedUser };
type Fields = {
  username: string;
  realname: string;
  role: 'admin' | 'user';
  disabled: boolean;
  password: string;
};

const isAdmin = (user: ManagedUser) => parseRoles(user.roles).includes('admin');

export default function UserManagement() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const [form] = Form.useForm<Fields>();

  const loadUsers = async () => {
    setLoading(true);
    try {
      setUsers(await listManagedUsers());
    } catch {
      // 请求层负责显示错误。
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const submit = async (values: Fields) => {
    if (!editor) return;
    setSaving(true);
    try {
      if (editor.mode === 'create') {
        const { username, realname, role, password } = values;
        await createManagedUser({ username, realname, role, password });
        setSearch('');
      } else if (editor.mode === 'edit') {
        const { user } = editor;
        await updateManagedUser(user.id, {
          realname: user.hasProfile ? values.realname : undefined,
          role: user.isCurrent ? (isAdmin(user) ? 'admin' : 'user') : values.role,
          disabled: user.isCurrent ? user.disabled : values.disabled,
        });
      } else {
        await resetManagedUserPassword(editor.user.id, values.password);
      }
      message.success(editor.mode === 'create' ? '用户已创建' : editor.mode === 'edit' ? '用户已更新' : '密码已重置');
      setEditor(undefined);
      void loadUsers();
    } catch {
      // 请求层负责显示错误，保留表单供用户修正。
    } finally {
      setSaving(false);
    }
  };

  const keyword = search.trim().toLowerCase();
  const shownUsers = users.filter(
    (user) => user.username.toLowerCase().includes(keyword) || user.realname.toLowerCase().includes(keyword),
  );
  const selected = editor && editor.mode !== 'create' ? editor.user : undefined;
  const isCreating = editor?.mode === 'create';
  const isResetting = editor?.mode === 'reset';
  const titles = { create: '新增用户', edit: '编辑用户', reset: '重置密码' };

  return (
    <Card
      title="用户管理"
      extra={
        <Space>
          <Button loading={loading} onClick={loadUsers}>
            刷新
          </Button>
          <Button type="primary" onClick={() => setEditor({ mode: 'create' })}>
            新增用户
          </Button>
        </Space>
      }
    >
      <Input
        aria-label="搜索用户"
        placeholder="搜索用户名或姓名"
        allowClear
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        style={{ maxWidth: 320, marginBottom: 16 }}
      />
      <Table<ManagedUser>
        rowKey="id"
        loading={loading}
        dataSource={shownUsers}
        pagination={{ defaultPageSize: 10, showSizeChanger: true }}
        scroll={{ x: 800 }}
        columns={[
          {
            title: '用户名',
            dataIndex: 'username',
            render: (value: string, user) => (
              <Space>
                {value || '—'}
                {user.isCurrent && <Tag>当前账号</Tag>}
              </Space>
            ),
          },
          { title: '姓名', dataIndex: 'realname', render: (value: string) => value || '—' },
          { title: '角色', render: (_, user) => (isAdmin(user) ? <Tag color="blue">管理员</Tag> : '普通用户') },
          { title: '状态', render: (_, user) => (user.disabled ? <Tag>已停用</Tag> : <Tag color="green">已启用</Tag>) },
          {
            title: '最后活动时间',
            dataIndex: 'lastActiveTime',
            width: 170,
            render: (value: string) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '—'),
          },
          {
            title: '操作',
            render: (_, user) => (
              <Space>
                <Button type="link" onClick={() => setEditor({ mode: 'edit', user })}>
                  编辑
                </Button>
                {!user.isCurrent && (
                  <Button type="link" onClick={() => setEditor({ mode: 'reset', user })}>
                    重置密码
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      {editor && (
        <Modal
          title={titles[editor.mode]}
          open
          confirmLoading={saving}
          onOk={() => form.submit()}
          onCancel={() => !saving && setEditor(undefined)}
        >
          <Form
            form={form}
            layout="vertical"
            onFinish={submit}
            clearOnDestroy
            disabled={saving}
            initialValues={{
              username: selected?.username,
              realname: selected?.realname,
              role: selected && isAdmin(selected) ? 'admin' : 'user',
              disabled: selected?.disabled ?? false,
            }}
          >
            <Form.Item
              name="username"
              label="用户名"
              rules={[{ required: isCreating, whitespace: true, max: 30, message: '请输入 1 至 30 个字符' }]}
            >
              <Input disabled={!isCreating} autoComplete="off" />
            </Form.Item>
            {!isResetting && (
              <>
                {(isCreating || selected?.hasProfile) && (
                  <Form.Item
                    name="realname"
                    label="姓名"
                    rules={[
                      {
                        required: isCreating || Boolean(selected?.realname),
                        whitespace: true,
                        max: 10,
                        message: '请输入 1 至 10 个字符',
                      },
                    ]}
                  >
                    <Input />
                  </Form.Item>
                )}
                <Form.Item name="role" label="角色">
                  <Select
                    disabled={selected?.isCurrent}
                    options={[
                      { value: 'user', label: '普通用户' },
                      { value: 'admin', label: '管理员' },
                    ]}
                  />
                </Form.Item>
                {!isCreating && (
                  <Form.Item
                    name="disabled"
                    label="停用账号"
                    valuePropName="checked"
                    extra="停用后，用户无法继续使用此账号登录。"
                  >
                    <Switch disabled={selected?.isCurrent} />
                  </Form.Item>
                )}
              </>
            )}
            {(isCreating || isResetting) && (
              <Form.Item
                name="password"
                label={isCreating ? '初始密码' : '新密码'}
                rules={[{ required: true, message: '请输入密码' }]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
            )}
          </Form>
        </Modal>
      )}
    </Card>
  );
}
