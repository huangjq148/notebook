-- The business tables hold application data. Keep them on rollback.
DROP FUNCTION IF EXISTS notebook_number(text);
DROP INDEX IF EXISTS idx_order_owner_date, idx_order_owner_created,
    idx_operation_log_created, idx_operation_log_user, idx_operation_log_module, idx_operation_log_action;
