ALTER TABLE t_user_account ADD COLUMN IF NOT EXISTS roles varchar(200) NOT NULL DEFAULT 'user';
