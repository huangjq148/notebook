package api

import (
	"crypto/subtle"
	"fmt"
	"log"
	"strings"
	"time"

	"hjq-notebook/internal/config"
	"hjq-notebook/internal/database"
	"hjq-notebook/internal/utils"

	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt"
	"golang.org/x/crypto/bcrypt"
)

type Account struct {
	// 对应id表字段
	Id string `db:"id"`
	// 对应name表字段
	Username string `db:"username" json:"username" form:"username"`
	// 对应age表字段
	Password string `db:"password" json:"password"`
	// 对应rmb表字段
	Status     string  `db:"status"`
	UserId     string  `db:"userid"`
	Roles      string  `db:"roles"`
	CreateUser *string `db:"createuser"`
	CreateTime string  `db:"createtime"`
	UpdateTime string  `db:"updatetime"`
	Disabled   bool    `db:"disabled"`
	Version    int     `db:"session_version"`
}

// Hello hanlde api status
func Login(c *fiber.Ctx) error {
	db := database.DBConn
	input := new(Account)

	if err := c.BodyParser(input); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": "error", "message": "Error on login request", "data": err})
	}

	var accountInfo Account

	// 先按用户名取账号，再在 Go 侧校验密码：
	//   * bcrypt 哈希（$2 前缀）：CompareHashAndPassword；
	//   * 老库既有明文：常量时间比较，保证老账号原密码仍可直接登录。
	// 这样数据库里既可以是 bcrypt，也可以是历史明文，且不会把密码拼进 SQL。
	//
	// roles 列在老库可能不存在：只有启动探测到该列时才查询，避免 Unknown column 直接 500。
	// 探测结果由 database.EnsureRoleSupport() 在 main.go 里缓存。
	const accountFields = "select id, COALESCE(userId, '') AS userId, username, password, disabled, session_version"
	const byUsername = " from t_user_account where lower(username)=lower(?) order by id limit 1"
	loginSql := accountFields + byUsername
	if database.RoleColumnReady() {
		loginSql = accountFields + ", roles" + byUsername
	}

	e := db.Get(&accountInfo, database.Bind(loginSql), input.Username)

	// 兜底：探测通过但列实际不存在（例如运行期被 DROP）时识别 PostgreSQL 42703，
	// 降级重试一次不带 roles 的 SQL，保证登录绝不 500。
	if e != nil && database.RoleColumnReady() && database.IsUnknownColumnError(e) {
		database.MarkRoleColumnMissing()
		fmt.Println("[warn] [角色] 查询 t_user_account.roles 失败（42703），已降级为无角色模式，" +
			database.RoleColumnHint)
		e = db.Get(&accountInfo, database.Bind(accountFields+byUsername), input.Username)
	}

	if e != nil || accountInfo.Disabled || !passwordMatches(accountInfo.Password, input.Password) {
		if e != nil {
			fmt.Println("err=", e)
		}
		return c.JSON(fiber.Map{"status": "error", "message": "用户名或密码错误"})
	}

	token := jwt.New(jwt.SigningMethodHS256)

	claims := token.Claims.(jwt.MapClaims)
	// token 中的 user_id 会被当作 t_user.id 使用，优先取账号关联的 userId
	userId := accountInfo.UserId
	if userId == "" {
		userId = accountInfo.Id
	}
	claims["username"] = accountInfo.Username
	claims["user_id"] = userId
	claims["account_id"] = accountInfo.Id
	claims["session_version"] = accountInfo.Version
	// roles 用逗号串（与库里存储格式一致）；为空/缺失一律回落 user，
	// 保证「角色信息缺失」不会变成「无限制」。
	roles := utils.NormalizeRoles(accountInfo.Roles)
	claims["roles"] = roles
	claims["exp"] = time.Now().Add(time.Hour * 24 * 30).Unix()

	t, err := token.SignedString([]byte(config.Config("SECRET")))
	if err != nil {
		return c.SendStatus(fiber.StatusInternalServerError)
	}
	if _, err := db.Exec(database.Bind("UPDATE t_user_account SET last_active_time = ? WHERE id = ?"),
		utils.GetNow(), accountInfo.Id); err != nil {
		log.Printf("更新登录账号最后活动时间失败: %v", err)
	}
	return c.JSON(fiber.Map{"status": "success", "data": fiber.Map{"userId": userId, "access_token": t, "roles": roles}})
}

// passwordMatches 同时兼容 bcrypt 哈希与老库明文密码。
func passwordMatches(stored, input string) bool {
	if stored == "" {
		return false
	}
	if strings.HasPrefix(stored, "$2") {
		return bcrypt.CompareHashAndPassword([]byte(stored), []byte(input)) == nil
	}
	return subtle.ConstantTimeCompare([]byte(stored), []byte(input)) == 1
}
