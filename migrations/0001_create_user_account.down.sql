DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM schema_migration_flags WHERE name = '0001_created_t_user_account') THEN
    DROP TABLE IF EXISTS t_user_account;
  END IF;
END
$$;
DROP TABLE schema_migration_flags;
