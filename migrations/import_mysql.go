package migrations

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
)

var mysqlBusinessTables = []string{
	"t_user", "t_user_account", "t_product", "t_stock", "t_contact", "t_order",
	"t_alarm", "t_student_work", "t_calculator", "t_operation_log",
	"t_data_sync_config", "t_order_batch",
}

// ImportMySQL copies a read-only snapshot into a fresh PostgreSQL database.
func ImportMySQL(ctx context.Context, target, source *sql.DB) error {
	snapshot, err := source.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return fmt.Errorf("打开 MySQL 只读快照失败: %w", err)
	}
	defer snapshot.Rollback()

	var hasAccounts bool
	if err := snapshot.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='t_user_account')").Scan(&hasAccounts); err != nil {
		return fmt.Errorf("检查 MySQL 源库失败: %w", err)
	}
	if !hasAccounts {
		return fmt.Errorf("MySQL 源库缺少 t_user_account，请检查连接的数据库")
	}

	return withLock(ctx, target, func(r *runner, ctx context.Context) error {
		versions, err := r.appliedVersions(ctx)
		if err != nil {
			return err
		}
		if len(versions) != 0 {
			return fmt.Errorf("PostgreSQL 目标库已初始化，请选择一个新的空数据库")
		}
		all, err := loadMigrations()
		if err != nil {
			return err
		}
		tx, err := r.conn.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()

		for _, table := range mysqlBusinessTables {
			var exists bool
			if err := tx.QueryRowContext(ctx, "SELECT to_regclass($1) IS NOT NULL", table).Scan(&exists); err != nil {
				return err
			}
			if exists {
				return fmt.Errorf("PostgreSQL 目标表 %s 已存在，请选择一个新的空数据库", table)
			}
		}

		// Load business rows before the admin migration checks for an existing account.
		var admin migration
		for _, m := range all {
			if m.Version == "0003" {
				admin = m
				continue
			}
			if err := applyMigration(ctx, tx, m, true); err != nil {
				return fmt.Errorf("创建目标结构 %s 失败: %w", m.Version, err)
			}
		}

		counts := make([]int64, 0, len(mysqlBusinessTables))
		for _, table := range mysqlBusinessTables {
			count, err := importMySQLTable(ctx, tx, snapshot, table)
			if err != nil {
				return fmt.Errorf("迁移 %s 失败: %w", table, err)
			}
			counts = append(counts, count)
		}
		if err := applyMigration(ctx, tx, admin, true); err != nil {
			return fmt.Errorf("初始化管理员失败: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		for i, table := range mysqlBusinessTables {
			fmt.Printf("%s：导入 %d 行\n", table, counts[i])
		}
		return nil
	})
}

func importMySQLTable(ctx context.Context, target, source *sql.Tx, table string) (int64, error) {
	columns, err := source.QueryContext(ctx, "SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? ORDER BY ordinal_position", table)
	if err != nil {
		return 0, err
	}
	defer columns.Close()

	var from, into, params []string
	hasID := false
	for columns.Next() {
		var name string
		if err := columns.Scan(&name); err != nil {
			return 0, err
		}
		from = append(from, "`"+strings.ReplaceAll(name, "`", "``")+"`")
		into = append(into, `"`+strings.ReplaceAll(strings.ToLower(name), `"`, `""`)+`"`)
		params = append(params, fmt.Sprintf("$%d", len(params)+1))
		hasID = hasID || strings.EqualFold(name, "id")
	}
	if err := columns.Err(); err != nil {
		return 0, err
	}
	if len(from) == 0 {
		return 0, nil
	}

	var nextID sql.NullInt64
	if hasID {
		if err := source.QueryRowContext(ctx, "SELECT auto_increment FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?", table).Scan(&nextID); err != nil {
			return 0, err
		}
	}

	// Table names come from mysqlBusinessTables and column names are quoted.
	insert := "INSERT INTO " + table + " (" + strings.Join(into, ",") + ") VALUES (" + strings.Join(params, ",") + ")"
	rows, err := source.QueryContext(ctx, "SELECT "+strings.Join(from, ",")+" FROM "+table)
	if err != nil {
		return 0, err
	}
	defer rows.Close()

	values := make([]sql.NullString, len(from))
	scan := make([]interface{}, len(values))
	args := make([]interface{}, len(values))
	for i := range values {
		scan[i] = &values[i]
	}
	var count int64
	for rows.Next() {
		if err := rows.Scan(scan...); err != nil {
			return count, err
		}
		for i, value := range values {
			args[i] = nil
			if value.Valid {
				args[i] = value.String
			}
		}
		if _, err := target.ExecContext(ctx, insert, args...); err != nil {
			return count, fmt.Errorf("写入第 %d 行: %w", count+1, err)
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return count, err
	}

	if hasID {
		var restart int64
		if err := target.QueryRowContext(ctx, "SELECT COALESCE(MAX(id)::bigint, 0) + 1 FROM "+table).Scan(&restart); err != nil {
			return count, err
		}
		if nextID.Valid && nextID.Int64 > restart {
			restart = nextID.Int64
		}
		if restart < 1 {
			restart = 1
		}
		if _, err := target.ExecContext(ctx, fmt.Sprintf("ALTER TABLE %s ALTER COLUMN id RESTART WITH %d", table, restart)); err != nil {
			return count, err
		}
	}
	return count, nil
}
