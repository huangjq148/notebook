DELETE FROM t_user_account WHERE lower(username) = 'huangjq'
  AND EXISTS (SELECT 1 FROM schema_migration_flags WHERE name = '0003_created_huangjq');

UPDATE t_user_account SET roles = 'user'
WHERE lower(username) = 'huangjq' AND roles = 'admin,user';

DELETE FROM schema_migration_flags WHERE name = '0003_created_huangjq';
