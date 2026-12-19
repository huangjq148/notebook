package middleware

import (
	"database/sql"
	"errors"
	"log"

	"hjq-notebook/internal/database"

	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt/v4"
)

type AccountSession struct {
	ID      int `db:"id"`
	Version int `db:"session_version"`
	UserID  string
}

const accountSessionKey = "account-session"

func CurrentSession(c *fiber.Ctx) AccountSession {
	return c.Locals(accountSessionKey).(AccountSession)
}

func SessionExpired(c *fiber.Ctx) error {
	return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
		"status": "error", "code": 401, "message": "登录已失效，请重新登录",
	})
}

func User() fiber.Handler {
	return func(c *fiber.Ctx) error {
		token := c.Locals("user").(*jwt.Token)
		claims := token.Claims.(jwt.MapClaims)
		userID, _ := claims["user_id"].(string)
		username, _ := claims["username"].(string)
		if userID == "" || username == "" {
			return SessionExpired(c)
		}
		version, _ := claims["session_version"].(float64)
		session := AccountSession{UserID: userID}
		query := `SELECT id, session_version FROM t_user_account
			WHERE lower(username) = lower(?) AND username = ? AND NOT disabled
			  AND COALESCE(NULLIF(userid, ''), id::text) = ?`
		args := []interface{}{username, username, userID}
		// 老会话没有 account_id 和 session_version，沿用原有身份字段与初始版本。
		if accountID, _ := claims["account_id"].(string); accountID != "" {
			query += " AND id = ?"
			args = append(args, accountID)
		}
		query += " ORDER BY id LIMIT 1"
		err := database.DBConn.Get(&session, database.Bind(query), args...)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && float64(session.Version) != version) {
			return SessionExpired(c)
		}
		if err != nil {
			log.Printf("查询登录会话失败: %v", err)
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"status": "error", "message": "无法验证登录会话",
			})
		}
		c.Locals(accountSessionKey, session)

		// 必须用 Set（不能用 Add）：fasthttp 的 Peek 返回同名头的第一个值，
		// 用 Add 追加会让客户端自带的 current_user_id 覆盖服务端注入的可信值，
		// 导致审计日志 userId 可伪造、overview 等按该头取 userId 的接口被越权读。
		c.Request().Header.Set("current_user_id", userID)

		return c.Next()
	}
}
