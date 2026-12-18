WITH profile AS (
  INSERT INTO t_user (realname)
  SELECT 'huangjq'
  WHERE NOT EXISTS (SELECT 1 FROM t_user_account WHERE lower(username) = 'huangjq')
  RETURNING id
), created AS (
  INSERT INTO t_user_account (username, password, userid, roles, createuser, updateuser)
  SELECT 'huangjq', '{{ADMIN_INIT_PASSWORD_HASH}}', id::text, 'admin,user', id, id FROM profile
  RETURNING id
)
INSERT INTO schema_migration_flags (name)
SELECT '0003_created_huangjq' FROM created ON CONFLICT DO NOTHING;

UPDATE t_user_account SET roles = 'admin,user'
WHERE lower(username) = 'huangjq' AND roles IS DISTINCT FROM 'admin,user';
