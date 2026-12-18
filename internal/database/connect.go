package database

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"

	"hjq-notebook/internal/config"

	"github.com/jackc/pgx/v4"
	"github.com/jackc/pgx/v4/stdlib"
	"github.com/jmoiron/sqlx"
)

var DBConn *sqlx.DB

func Bind(query string) string {
	return sqlx.Rebind(sqlx.DOLLAR, query)
}

func OpenPostgres(dsn string) (*sqlx.DB, error) {
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("PostgreSQL 连接配置无效")
	}
	// The existing API passes ownership IDs and numeric values as strings.
	// Let PostgreSQL interpret these parameters using the destination column types.
	cfg.PreferSimpleProtocol = true
	db := sqlx.NewDb(stdlib.OpenDB(*cfg), "pgx")
	db.SetConnMaxLifetime(100 * time.Second)
	db.SetMaxIdleConns(10)
	return db, nil
}

func OpenConfiguredPostgres(ctx context.Context) (*sqlx.DB, error) {
	host := strings.TrimSpace(config.Config("DB_HOST"))
	user := strings.TrimSpace(config.Config("DB_USER"))
	dbName := strings.TrimSpace(config.Config("DB_NAME"))
	if host == "" || user == "" || dbName == "" {
		return nil, fmt.Errorf("数据库配置不完整，请设置 DB_HOST、DB_USER 和 DB_NAME")
	}

	port := strings.TrimSpace(config.Config("DB_PORT"))
	if port == "" {
		port = "5432"
	}
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 1 || portNumber > 65535 {
		return nil, fmt.Errorf("数据库配置错误：DB_PORT 不是有效端口")
	}

	sslMode := strings.TrimSpace(config.Config("DB_SSLMODE"))
	if sslMode == "" {
		sslMode = "prefer"
	}
	address := net.JoinHostPort(host, port)
	dsn := url.URL{
		Scheme:   "postgres",
		Host:     address,
		User:     url.UserPassword(user, config.Config("DB_PASSWORD")),
		Path:     "/" + dbName,
		RawPath:  "/" + url.PathEscape(dbName),
		RawQuery: url.Values{"sslmode": {sslMode}}.Encode(),
	}
	db, err := OpenPostgres(dsn.String())
	if err != nil {
		return nil, err
	}
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("数据库连接失败（%s / %s）：%w", address, dbName, err)
	}
	return db, nil
}

func ConnectDB() (string, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	db, err := OpenConfiguredPostgres(ctx)
	if err != nil {
		return err.Error(), false
	}
	DBConn = db
	return "数据库连接成功", true
}
