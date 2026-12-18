package migrations

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const adminHashPlaceholder = "{{ADMIN_INIT_PASSWORD_HASH}}"

var migrationFilePattern = regexp.MustCompile(`^([0-9]+)_([A-Za-z0-9_-]+)\.(up|down)\.sql$`)

type migration struct {
	Version     string
	Description string
	UpSQL       string
	DownSQL     string
}

type runner struct {
	conn *sql.Conn
}

// Up applies every pending migration in version order.
func Up(ctx context.Context, db *sql.DB) error {
	return withLock(ctx, db, (*runner).up)
}

// Down rolls back versions newer than target, or all versions when target is 0.
func Down(ctx context.Context, db *sql.DB, target string) error {
	return withLock(ctx, db, func(r *runner, ctx context.Context) error {
		return r.down(ctx, target)
	})
}

// Status prints the applied versions.
func Status(ctx context.Context, db *sql.DB) error {
	return withLock(ctx, db, (*runner).printStatus)
}

func withLock(ctx context.Context, db *sql.DB, run func(*runner, context.Context) error) error {
	conn, err := db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("获取迁移数据库连接失败: %w", err)
	}
	defer conn.Close()

	// Session locks keep version checks and changes serialized across instances.
	const lock = "hashtext('hjq-notebook:migrations'), hashtext(current_schema())"
	if _, err := conn.ExecContext(ctx, "SELECT pg_advisory_lock("+lock+")"); err != nil {
		discardConnection(conn)
		return fmt.Errorf("获取数据库迁移锁失败: %w", err)
	}
	defer func() {
		releaseCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		var released bool
		if err := conn.QueryRowContext(releaseCtx, "SELECT pg_advisory_unlock("+lock+")").Scan(&released); err != nil || !released {
			discardConnection(conn)
		}
	}()

	r := &runner{conn: conn}
	if err := r.ensureVersionTable(ctx); err != nil {
		return err
	}
	return run(r, ctx)
}

func discardConnection(conn *sql.Conn) {
	// Returning ErrBadConn closes the session instead of pooling a connection
	// that might still hold the advisory lock.
	_ = conn.Raw(func(interface{}) error { return driver.ErrBadConn })
}

func (r *runner) ensureVersionTable(ctx context.Context) error {
	const ddl = "CREATE TABLE IF NOT EXISTS schema_migrations (" +
		"version varchar(64) NOT NULL," +
		"description varchar(255) NOT NULL DEFAULT ''," +
		"applied_at varchar(19) NOT NULL," +
		"PRIMARY KEY (version)" +
		")"
	if _, err := r.conn.ExecContext(ctx, ddl); err != nil {
		return fmt.Errorf("创建 schema_migrations 表失败: %w", err)
	}
	return nil
}

func (r *runner) appliedVersions(ctx context.Context) ([]string, error) {
	rows, err := r.conn.QueryContext(ctx, "SELECT version FROM schema_migrations ORDER BY version")
	if err != nil {
		return nil, fmt.Errorf("读取已执行版本失败: %w", err)
	}
	defer rows.Close()

	var versions []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		versions = append(versions, v)
	}
	return versions, rows.Err()
}

func loadMigrations() ([]migration, error) {
	entries, err := FS.ReadDir(".")
	if err != nil {
		return nil, fmt.Errorf("读取内嵌迁移脚本失败: %w", err)
	}

	byVersion := map[string]*migration{}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		match := migrationFilePattern.FindStringSubmatch(name)
		if match == nil {
			continue
		}
		content, err := FS.ReadFile(name)
		if err != nil {
			return nil, fmt.Errorf("读取迁移脚本 %s 失败: %w", name, err)
		}
		m := byVersion[match[1]]
		if m == nil {
			m = &migration{Version: match[1], Description: match[2]}
			byVersion[match[1]] = m
		}
		switch match[3] {
		case "up":
			m.UpSQL = string(content)
		case "down":
			m.DownSQL = string(content)
		}
	}

	result := make([]migration, 0, len(byVersion))
	for _, m := range byVersion {
		if strings.TrimSpace(m.UpSQL) == "" {
			return nil, fmt.Errorf("迁移版本 %s 缺少 up 脚本", m.Version)
		}
		result = append(result, *m)
	}
	sort.Slice(result, func(i, j int) bool {
		return versionLess(result[i].Version, result[j].Version)
	})
	return result, nil
}

func versionLess(a, b string) bool {
	ai, aerr := strconv.Atoi(a)
	bi, berr := strconv.Atoi(b)
	if aerr == nil && berr == nil {
		return ai < bi
	}
	return a < b
}

func (r *runner) up(ctx context.Context) error {
	all, err := loadMigrations()
	if err != nil {
		return err
	}
	applied, err := r.appliedVersions(ctx)
	if err != nil {
		return err
	}
	appliedSet := map[string]bool{}
	for _, v := range applied {
		appliedSet[v] = true
	}

	pending := make([]migration, 0, len(all))
	for _, m := range all {
		if !appliedSet[m.Version] {
			pending = append(pending, m)
		}
	}
	if len(pending) == 0 {
		fmt.Printf("已是最新版本（当前版本：%s），无需迁移\n", blankIfEmpty(strings.Join(applied, ",")))
		return nil
	}

	for _, m := range pending {
		if err := r.apply(ctx, m, true); err != nil {
			return err
		}
		fmt.Printf("已应用迁移 %s（%s）\n", m.Version, m.Description)
	}
	return r.printStatus(ctx)
}

func (r *runner) down(ctx context.Context, target string) error {
	all, err := loadMigrations()
	if err != nil {
		return err
	}
	byVersion := map[string]migration{}
	for _, m := range all {
		byVersion[m.Version] = m
	}

	applied, err := r.appliedVersions(ctx)
	if err != nil {
		return err
	}
	if target != "0" && !containsVersion(applied, target) {
		return fmt.Errorf("目标版本 %s 不在已执行版本中（已执行：%s）", target, blankIfEmpty(strings.Join(applied, ",")))
	}

	sort.Slice(applied, func(i, j int) bool {
		return versionLess(applied[j], applied[i])
	})

	rolledBack := 0
	for _, version := range applied {
		if target != "0" && !versionLess(target, version) {
			continue
		}
		m, ok := byVersion[version]
		if !ok {
			return fmt.Errorf("找不到版本 %s 的迁移定义", version)
		}
		if strings.TrimSpace(m.DownSQL) == "" {
			return fmt.Errorf("迁移版本 %s 缺少 down 脚本", version)
		}
		if err := r.apply(ctx, m, false); err != nil {
			return err
		}
		rolledBack++
		fmt.Printf("已回滚迁移 %s（%s）\n", version, m.Description)
	}
	if rolledBack == 0 {
		fmt.Printf("目标版本 %s 已满足，无需回滚\n", target)
	}
	return r.printStatus(ctx)
}

func (r *runner) printStatus(ctx context.Context) error {
	versions, err := r.appliedVersions(ctx)
	if err != nil {
		return err
	}
	fmt.Printf("当前已执行版本：%s\n", blankIfEmpty(strings.Join(versions, ",")))
	return nil
}

func (r *runner) apply(ctx context.Context, m migration, up bool) error {
	tx, err := r.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := applyMigration(ctx, tx, m, up); err != nil {
		return fmt.Errorf("迁移 %s（%s）失败: %w", m.Version, m.Description, err)
	}
	return tx.Commit()
}

func applyMigration(ctx context.Context, tx *sql.Tx, m migration, up bool) error {
	script := m.DownSQL
	if up {
		script = m.UpSQL
	}
	if strings.Contains(script, adminHashPlaceholder) {
		hash, err := resolveAdminHash(ctx, tx)
		if err != nil {
			return err
		}
		script = strings.ReplaceAll(script, adminHashPlaceholder, hash)
	}
	// PostgreSQL parses the whole script, including dollar-quoted function bodies.
	if _, err := tx.ExecContext(ctx, script); err != nil {
		return err
	}
	if up {
		_, err := tx.ExecContext(ctx,
			"INSERT INTO schema_migrations (version,description,applied_at) VALUES ($1,$2,$3)",
			m.Version, m.Description, time.Now().Format("2006-01-02 15:04:05"))
		return err
	}
	_, err := tx.ExecContext(ctx, "DELETE FROM schema_migrations WHERE version = $1", m.Version)
	return err
}

func resolveAdminHash(ctx context.Context, tx *sql.Tx) (string, error) {
	var exists bool
	err := tx.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM t_user_account WHERE lower(username) = 'huangjq')").Scan(&exists)
	if err != nil || exists {
		return "", err
	}
	password := os.Getenv("ADMIN_INIT_PASSWORD")
	if password == "" {
		return "", fmt.Errorf("数据库配置错误: 需要创建管理员 huangjq 时必须设置 ADMIN_INIT_PASSWORD")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", fmt.Errorf("生成管理员密码哈希失败: %w", err)
	}
	return string(hash), nil
}

func containsVersion(versions []string, want string) bool {
	for _, v := range versions {
		if v == want {
			return true
		}
	}
	return false
}

func blankIfEmpty(value string) string {
	if strings.TrimSpace(value) == "" {
		return "(空)"
	}
	return value
}
