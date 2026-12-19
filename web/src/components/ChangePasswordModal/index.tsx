import { changePassword } from '@/services/auth';
import { useUser } from '@/store';
import { clearActiveSession } from '@/utils/auth';
import { Form, Input, Modal, message } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

interface PasswordFields {
  currentPassword: string;
  newPassword: string;
}

export default function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<PasswordFields>();
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();
  const setRoles = useUser((state) => state.setRoles);

  const submit = async ({ currentPassword, newPassword }: PasswordFields) => {
    setSaving(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setRoles();
      clearActiveSession();
      message.success('密码已修改，请使用新密码登录');
      onClose();
      navigate('/login', { replace: true });
    } catch {
      // 请求层负责显示错误，保留表单供用户修正。
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="修改密码"
      open={open}
      onOk={() => form.submit()}
      onCancel={() => !saving && onClose()}
      confirmLoading={saving}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" onFinish={submit} disabled={saving} clearOnDestroy>
        <Form.Item name="currentPassword" label="当前密码" rules={[{ required: true, message: '请输入当前密码' }]}>
          <Input.Password autoComplete="current-password" />
        </Form.Item>
        <Form.Item name="newPassword" label="新密码" rules={[{ required: true, message: '请输入新密码' }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
