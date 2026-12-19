ALTER TABLE t_user_account
  ADD COLUMN disabled boolean NOT NULL DEFAULT false,
  ADD COLUMN session_version integer NOT NULL DEFAULT 0;
