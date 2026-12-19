package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"strconv"
	"strings"
	"unicode/utf8"

	"hjq-notebook/internal/database"
	"hjq-notebook/internal/middleware"
	"hjq-notebook/internal/oplog"
	"hjq-notebook/internal/utils"

	"github.com/gofiber/fiber/v2"
	"github.com/jmoiron/sqlx"
	"golang.org/x/crypto/bcrypt"
)

func ChangePassword(c *fiber.Ctx) error {
	var input struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if json.Unmarshal(c.Body(), &input) != nil || input.CurrentPassword == "" {
		return accountError(c, fiber.ErrBadRequest, "请输入当前密码和新密码")
	}

	session := middleware.CurrentSession(c)
	var stored string
	err := database.DBConn.Get(&stored, database.Bind(`SELECT COALESCE(password, '') FROM t_user_account
		WHERE id = ? AND session_version = ? AND NOT disabled`), session.ID, session.Version)
	if errors.Is(err, sql.ErrNoRows) {
		return middleware.SessionExpired(c)
	}
	if err != nil {
		return accountFailure(c, err)
	}
	if !passwordMatches(stored, input.CurrentPassword) {
		return accountError(c, fiber.ErrBadRequest, "当前密码错误")
	}
	hash, err := hashNewPassword(input.NewPassword)
	if err != nil {
		return accountFailure(c, err)
	}

	err = database.DBConn.Get(new(int), database.Bind(`UPDATE t_user_account
		SET password = ?, session_version = session_version + 1, updateuser = ?, updatetime = ?
		WHERE id = ? AND session_version = ? AND NOT disabled RETURNING id`),
		hash, session.UserID, utils.GetNow(), session.ID, session.Version)
	if errors.Is(err, sql.ErrNoRows) {
		return middleware.SessionExpired(c)
	}
	if err != nil {
		return accountFailure(c, err)
	}
	oplog.SetTargetID(c, session.ID)
	return c.JSON(fiber.Map{"status": "success"})
}

type managedUser struct {
	ID             int    `db:"id" json:"id"`
	Username       string `db:"username" json:"username"`
	RealName       string `db:"realname" json:"realname"`
	Roles          string `db:"roles" json:"roles"`
	Disabled       bool   `db:"disabled" json:"disabled"`
	HasProfile     bool   `db:"has_profile" json:"hasProfile"`
	IsCurrent      bool   `db:"is_current" json:"isCurrent"`
	LastActiveTime string `db:"last_active_time" json:"lastActiveTime"`
}

func ListManagedUsers(c *fiber.Ctx) error {
	users := []managedUser{}
	err := database.DBConn.Select(&users, database.Bind(`SELECT a.id, COALESCE(a.username, '') AS username,
		COALESCE(u.realname, '') AS realname, a.roles, a.disabled,
		u.id IS NOT NULL AS has_profile, a.id = ? AS is_current,
		COALESCE(a.last_active_time, '') AS last_active_time
		FROM t_user_account a LEFT JOIN t_user u ON u.id::text = a.userid ORDER BY lower(a.username), a.id`),
		middleware.CurrentSession(c).ID)
	if err != nil {
		return accountFailure(c, err)
	}
	return c.JSON(fiber.Map{"status": "success", "data": users})
}

func CreateManagedUser(c *fiber.Ctx) error {
	var input struct {
		Username string `json:"username"`
		RealName string `json:"realname"`
		Role     string `json:"role"`
		Password string `json:"password"`
	}
	if json.Unmarshal(c.Body(), &input) != nil {
		return accountError(c, fiber.ErrBadRequest, "请填写有效的账号信息")
	}
	username, realName := strings.TrimSpace(input.Username), strings.TrimSpace(input.RealName)
	if username == "" || utf8.RuneCountInString(username) > 30 || strings.ContainsRune(username, 0) {
		return accountError(c, fiber.ErrBadRequest, "用户名须为 1 至 30 个字符")
	}
	if err := validateRole(input.Role); err != nil {
		return accountFailure(c, err)
	}
	if err := validateRealName(realName); err != nil {
		return accountFailure(c, err)
	}
	hash, err := hashNewPassword(input.Password)
	if err != nil {
		return accountFailure(c, err)
	}
	return writeManagedUser(c, func(tx *sqlx.Tx, session middleware.AccountSession) error {
		var exists bool
		if err := tx.Get(&exists, database.Bind("SELECT EXISTS (SELECT 1 FROM t_user_account WHERE lower(username) = lower(?))"), username); err != nil {
			return err
		}
		if exists {
			return fiber.NewError(fiber.StatusConflict, "用户名已存在")
		}

		var profileID, accountID int
		now := utils.GetNow()
		if err := tx.Get(&profileID, database.Bind(`INSERT INTO t_user (realname, createuser, updateuser, createtime, updatetime)
			VALUES (?, ?, ?, ?, ?) RETURNING id`), realName, session.UserID, session.UserID, now, now); err != nil {
			return err
		}
		if err := tx.Get(&accountID, database.Bind(`INSERT INTO t_user_account
			(username, password, userid, roles, createuser, updateuser, createtime, updatetime)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`),
			username, hash, strconv.Itoa(profileID), storedRoles(input.Role), session.UserID, session.UserID, now, now); err != nil {
			return err
		}
		oplog.SetTargetID(c, accountID)
		oplog.SetSnapshot(c, nil, managedUser{ID: accountID, Username: username, RealName: realName, Roles: storedRoles(input.Role), HasProfile: true})
		return nil
	})
}

func UpdateManagedUser(c *fiber.Ctx) error {
	var input struct {
		RealName *string `json:"realname"`
		Role     string  `json:"role"`
		Disabled *bool   `json:"disabled"`
	}
	id, err := c.ParamsInt("id")
	if err != nil || id <= 0 || json.Unmarshal(c.Body(), &input) != nil || input.Disabled == nil {
		return accountError(c, fiber.ErrBadRequest, "请填写有效的账号信息")
	}
	if input.RealName != nil {
		realName := strings.TrimSpace(*input.RealName)
		input.RealName = &realName
	}
	if err := validateRole(input.Role); err != nil {
		return accountFailure(c, err)
	}
	return writeManagedUser(c, func(tx *sqlx.Tx, session middleware.AccountSession) error {
		var user managedUser
		err := tx.Get(&user, database.Bind(`SELECT a.id, COALESCE(a.username, '') AS username,
			COALESCE(u.realname, '') AS realname, a.roles, a.disabled, u.id IS NOT NULL AS has_profile,
			COALESCE(a.last_active_time, '') AS last_active_time
			FROM t_user_account a LEFT JOIN t_user u ON u.id::text = a.userid WHERE a.id = ?`), id)
		if err != nil {
			return err
		}
		rolesChanged := utils.HasRole(user.Roles, utils.RoleAdmin) != (input.Role == utils.RoleAdmin)
		accessChanged := rolesChanged || user.Disabled != *input.Disabled
		if id == session.ID && accessChanged {
			return fiber.NewError(fiber.StatusBadRequest, "不能修改当前账号的角色或停用当前账号")
		}

		before := user
		now := utils.GetNow()
		if input.RealName != nil && user.RealName != *input.RealName {
			if !user.HasProfile {
				return fiber.NewError(fiber.StatusBadRequest, "该账号尚未关联用户资料")
			}
			if err := validateRealName(*input.RealName); err != nil {
				return err
			}
			if _, err := tx.Exec(database.Bind(`UPDATE t_user SET realname = ?, updateuser = ?, updatetime = ?
				WHERE id::text = (SELECT userid FROM t_user_account WHERE id = ?)`),
				*input.RealName, session.UserID, now, id); err != nil {
				return err
			}
			user.RealName = *input.RealName
		}
		if accessChanged {
			if rolesChanged {
				user.Roles = storedRoles(input.Role)
			}
			user.Disabled = *input.Disabled
			if _, err := tx.Exec(database.Bind(`UPDATE t_user_account SET roles = ?, disabled = ?,
				session_version = session_version + 1, updateuser = ?, updatetime = ? WHERE id = ?`),
				user.Roles, user.Disabled, session.UserID, now, id); err != nil {
				return err
			}
		}
		oplog.SetSnapshot(c, before, user)
		return nil
	})
}

func ResetManagedUserPassword(c *fiber.Ctx) error {
	var input struct {
		Password string `json:"password"`
	}
	id, err := c.ParamsInt("id")
	if err != nil || id <= 0 || json.Unmarshal(c.Body(), &input) != nil {
		return accountError(c, fiber.ErrBadRequest, "请输入新密码")
	}
	if id == middleware.CurrentSession(c).ID {
		return accountError(c, fiber.ErrBadRequest, "请通过“修改密码”更新当前账号的密码")
	}
	hash, err := hashNewPassword(input.Password)
	if err != nil {
		return accountFailure(c, err)
	}
	return writeManagedUser(c, func(tx *sqlx.Tx, session middleware.AccountSession) error {
		return tx.Get(new(int), database.Bind(`UPDATE t_user_account SET password = ?,
			session_version = session_version + 1, updateuser = ?, updatetime = ? WHERE id = ? RETURNING id`),
			hash, session.UserID, utils.GetNow(), id)
	})
}

func writeManagedUser(c *fiber.Ctx, apply func(*sqlx.Tx, middleware.AccountSession) error) error {
	session := middleware.CurrentSession(c)
	tx, err := database.DBConn.Beginx()
	if err != nil {
		return accountFailure(c, err)
	}
	defer tx.Rollback()

	// 串行化账号写入，保证用户名检查和管理员权限检查在同一次事务内生效。
	if _, err := tx.Exec("LOCK TABLE t_user_account IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return accountFailure(c, err)
	}
	var roles string
	err = tx.Get(&roles, database.Bind("SELECT roles FROM t_user_account WHERE id = ? AND session_version = ? AND NOT disabled"), session.ID, session.Version)
	if errors.Is(err, sql.ErrNoRows) {
		return middleware.SessionExpired(c)
	}
	if err != nil {
		return accountFailure(c, err)
	}
	if !utils.HasRole(roles, utils.RoleAdmin) {
		return accountError(c, fiber.ErrForbidden, "没有权限")
	}
	if err := apply(tx, session); err != nil {
		return accountFailure(c, err)
	}
	if err := tx.Commit(); err != nil {
		return accountFailure(c, err)
	}
	return c.JSON(fiber.Map{"status": "success"})
}

func validateRealName(realName string) error {
	if realName == "" || utf8.RuneCountInString(realName) > 10 || strings.ContainsRune(realName, 0) {
		return fiber.NewError(fiber.StatusBadRequest, "姓名须为 1 至 10 个字符")
	}
	return nil
}

func validateRole(role string) error {
	if role != utils.RoleUser && role != utils.RoleAdmin {
		return fiber.NewError(fiber.StatusBadRequest, "请选择有效的角色")
	}
	return nil
}

func storedRoles(role string) string {
	if role == utils.RoleAdmin {
		return utils.RoleAdmin + "," + utils.RoleUser
	}
	return utils.RoleUser
}

func hashNewPassword(password string) (string, error) {
	if password == "" {
		return "", fiber.NewError(fiber.StatusBadRequest, "请输入密码")
	}
	// bcrypt 只处理前 72 字节，拒绝会被截断的输入。
	if len(password) > 72 {
		return "", fiber.NewError(fiber.StatusBadRequest, "密码不能超过 72 字节")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(hash), err
}

func accountFailure(c *fiber.Ctx, err error) error {
	var apiErr *fiber.Error
	if errors.As(err, &apiErr) {
		return accountError(c, apiErr, apiErr.Message)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return accountError(c, fiber.ErrNotFound, "账号不存在")
	}
	log.Printf("账号操作失败: %v", err)
	return accountError(c, fiber.ErrInternalServerError, "账号操作失败，请稍后重试")
}

func accountError(c *fiber.Ctx, status *fiber.Error, message string) error {
	return c.Status(status.Code).JSON(fiber.Map{"status": "error", "message": message})
}
