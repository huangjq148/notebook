# PostgreSQL 数据库迁移

Go 服务和独立的 NestJS 服务使用同一套 PostgreSQL 表结构。Go 服务启动时自动应用内嵌迁移，使用 PostgreSQL advisory lock 串行执行。每个版本的 SQL 和版本记录在同一事务内提交。

## 新建数据库

在项目根目录的本地 `.env` 中设置 `DB_HOST`、`DB_PORT`（默认 `5432`）、`DB_USER`、`DB_PASSWORD` 和 `DB_NAME`。数据库须预先创建，连接账号须能在目标 schema 建表。远程数据库建议使用 `DB_SSLMODE=verify-full` 并安装服务器 CA，本机开发可用 `DB_SSLMODE=disable`。

首次创建 `huangjq` 管理员时需设置 `ADMIN_INIT_PASSWORD`。已有账号将沿用原密码，新建账号使用 bcrypt 保存密码。

使用 Compose 时，可从项目根目录执行 `docker compose up -d --build`。Compose 使用 PostgreSQL 16 和独立的 `postgres_data` 数据卷，容器内固定访问 `postgres:5432`。宿主机端口由 `POSTGRES_HOST_PORT` 控制，默认仅监听本机的 `5432`。

## 从已有 MySQL 导入

1. 备份 MySQL，停止旧服务的写入，并保留旧数据库和数据卷。先使用副本演练迁移。
2. 创建一个全新的 PostgreSQL 数据库。使用 Compose 时先执行 `docker compose up -d postgres`。导入完成之前先保持新应用停止，避免它提前初始化目标库。
3. 为迁移命令配置目标库的 `DB_*` 变量。宿主机连接 Compose 时使用 `DB_HOST=127.0.0.1` 和实际的 `POSTGRES_HOST_PORT`。项目根目录的 `.env` 若定义了 `DB_NAME`，应将它改为目标库名。
4. 通过环境变量提供 `MYSQL_SOURCE_DSN`。格式为 `user:password@tcp(mysql-host:3306)/source_database?charset=utf8mb4`。远程源库应按其证书设置 MySQL TLS。导入账号需要读取业务表的权限，MySQL 业务表应使用 InnoDB。
5. 在项目根目录执行以下命令。若源库没有 `huangjq` 账号，同时设置 `ADMIN_INIT_PASSWORD`。

   ```sh
   go run ./cmd/migrate import-mysql
   go run ./cmd/migrate status
   ```

6. 比对命令输出的逐表行数，确认账号登录、订单金额、库存和重试记录，再启动新应用。切换后使用 PostgreSQL 的 `pg_dump` 做全量备份。若需要回切，先停止新应用并核对切换后写入的数据。

导入命令从 MySQL 只读快照复制账号、订单、库存等业务表，也覆盖审计日志、邮件配置和订单提交回执。它保留业务行 ID、库存关联、时间文本和历史金额文本，并重置 PostgreSQL 自增序列。源库缺失的可选表会在目标创建为空表，旧 MySQL 迁移版本由 PostgreSQL 版本记录替代。已有应用表或迁移版本的目标库会被拒绝。建表、复制、序列重置和版本记录在同一事务中完成，导入失败可在原目标重试。

`resources/*.sql` 是历史 MySQL 文件。有 SQL 备份时，可先将其恢复到临时 MySQL，再通过上述命令导入。

## 维护命令

```sh
go run ./cmd/migrate up
go run ./cmd/migrate status
go run ./cmd/migrate set-password huangjq
go run ./cmd/migrate down 0004
```

重置密码时通过 `ADMIN_INIT_PASSWORD` 或 `NEW_PASSWORD` 提供新值。回滚前应停止应用并备份 PostgreSQL。回滚到 `0004` 以下会删除批量订单重试回执，回滚到 `0` 可能删除账号表。数据库回滚不会将 PostgreSQL 上的新写入同步回 MySQL。

订单事务集成测试使用 `NOTEBOOK_ORDER_TEST_POSTGRES_URL` 指向可创建和删除临时数据库的 PostgreSQL 实例。
