package database

import (
	"context"
	"database/sql"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"hjq-notebook/internal/config"

	"github.com/go-sql-driver/mysql"
	"github.com/jmoiron/sqlx"
)

var DBConn *sqlx.DB

func ConnectDB() (string, bool) {
	host := strings.TrimSpace(config.Config("DB_HOST"))
	user := strings.TrimSpace(config.Config("DB_USER"))
	dbName := strings.TrimSpace(config.Config("DB_NAME"))
	if host == "" || user == "" || dbName == "" {
		return "数据库配置不完整，请设置 DB_HOST、DB_USER 和 DB_NAME", false
	}

	port := strings.TrimSpace(config.Config("DB_PORT"))
	if port == "" {
		port = "3306"
	}
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 1 || portNumber > 65535 {
		return "数据库配置错误：DB_PORT 不是有效端口", false
	}

	cfg := mysql.NewConfig()
	cfg.User = user
	cfg.Passwd = config.Config("DB_PASSWORD")
	cfg.Net = "tcp"
	cfg.Addr = net.JoinHostPort(host, port)
	cfg.DBName = dbName
	cfg.Params = map[string]string{"charset": "utf8mb4"}
	cfg.ParseTime = true
	cfg.Loc = time.Local

	connector, err := mysql.NewConnector(cfg)
	if err != nil {
		return "数据库连接配置无效", false
	}
	db := sqlx.NewDb(sql.OpenDB(connector), "mysql")
	db.SetConnMaxLifetime(100 * time.Second)
	db.SetMaxIdleConns(10)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return fmt.Sprintf("数据库连接失败（%s / %s）：%v", cfg.Addr, dbName, err), false
	}

	DBConn = db
	fmt.Printf("数据库连接成功（%s / %s）\n", cfg.Addr, dbName)
	return "数据库连接成功", true
}
