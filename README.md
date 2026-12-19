# Fiber with Auth

[Postman collection](https://www.getpostman.com/collections/c862d012d5dcf50326f7)

## Endpoints

- GET /api - _Say hello_
  - POST /auth/login - _Login user_
  - GET /user/:id - _Get user_
  - POST /user - _Create user_
  - PATCH /user/:id - _Update user_
  - DELETE /user/:id - _Delete user_
  - GET /product - _Get all products_
  - GET /product/:id - _Get product_
  - POST /product - _Create product_
  - DELETE /product/:id - _Delete product_

# 构建镜像

在项目根目录执行 `docker build -t web .`

构建时间随前端产物写入。使用 `sh build.sh` 构建镜像时会自动写入 Git 提交号。通过 Compose 构建时，可执行 `docker compose build --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)"` 写入提交号。

# 使用 docker-compose 启动

- 构建服务 `docker-compose build`
- 启动服务 `docker-compose up -d`
- 查看容器状态 `docker-compose ps`
- 停止并删除容器 `docker-compose down`

# 数据库迁移

应用使用 PostgreSQL 16。首次启动会自动建表，创建管理员时需设置 `ADMIN_INIT_PASSWORD`。
已有 MySQL 数据请在启动新服务前使用 `go run ./cmd/migrate import-mysql` 导入。
连接配置、切换步骤和维护命令见 [数据库迁移说明](docs/database-migrations.md)。
