package api

import (
	"fmt"
	"hjq-notebook/internal/database"
	"hjq-notebook/internal/model"
	"hjq-notebook/internal/model/response"
	"hjq-notebook/internal/oplog"
	"hjq-notebook/internal/utils"
	"time"

	"github.com/gofiber/fiber/v2"
)

func SearchContact(c *fiber.Ctx) error {
	db := database.DBConn
	name := c.Query("name")
	userId := utils.GetUserId(c)
	queryResult := []model.Contact{}

	e := db.Select(&queryResult, database.Bind("SELECT "+database.ContactColumns+" FROM t_contact where createUser=? and realname ilike ?"), userId, "%"+name+"%")

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": e.Error()})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": queryResult})
}

func CreateContact(c *fiber.Ctx) error {
	db := database.DBConn
	var contact model.Contact
	userId := utils.GetUserId(c)

	if err := c.BodyParser(&contact); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": "error", "message": "参数格式错误", "data": err})
	}

	var id int64
	e := db.Get(&id, database.Bind("insert into t_contact(realname, phone, address,createTime,createUser) values(?,?,?,?,?) RETURNING id"),
		contact.Name, contact.Phone, contact.Address, time.Now().Format("2006-01-02"), userId)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "参数格式错误"})
	}

	// 操作日志：新增只记改后数据；能拿到自增主键就把它作为目标 ID
	oplog.SetSnapshot(c, nil, contact)
	oplog.SetTargetID(c, id)

	return c.JSON(fiber.Map{"status": "success", "message": "保存成功", "data": fiber.Map{"id": id}})
}

type ContactQuery struct {
	Id         string  `db:"id" json:"id"`
	Name       string  `db:"realname" json:"name" form:"name;required"`
	Phone      string  `db:"phone" json:"phone" `
	Address    string  `db:"address" json:"address" form:"address"`
	CreateUser *string `db:"createuser" json:"createUser"`
	UpdateUser *string `db:"updateuser" json:"updateUser"`
	CreateTime *string `db:"createtime" json:"createTime"`
	UpdateTime *string `db:"updatetime" json:"updateTime"`
}

func QueryContactList(c *fiber.Ctx) error {
	type ContactQueryCondition struct {
		Table   string `table:"t_contact"`
		Name    string `db:"realname" json:"name" op:"like"`
		Address string `db:"address" json:"address" op:"like"`
		Phone   string `db:"phone" json:"phone" op:"like"`
	}

	var queryResult []model.Contact

	result, e := database.QueryPage(c, &queryResult, database.ContactColumns, ContactQueryCondition{})

	if e != nil {
		return c.JSON(response.Error(e.Error()))
	}

	return c.JSON(response.Success(result, "查询成功"))
}

func DeleteContact(c *fiber.Ctx) error {
	db := database.DBConn
	id := c.Params("id")
	userId := utils.GetUserId(c)

	// 操作日志：删除前保留旧联系人
	var before model.Contact
	if e := db.Get(&before, database.Bind("SELECT "+database.ContactColumns+" FROM t_contact where id=?"), id); e == nil {
		oplog.SetSnapshot(c, before, nil)
	}

	result, e := db.Exec(database.Bind("delete from t_contact where 1=1 and createUser=? and id=?"), userId, id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "参数格式错误"})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "删除成功", "data": result})
}

func GetContactById(c *fiber.Ctx) error {
	db := database.DBConn
	id := c.Params("id")
	userId := utils.GetUserId(c)
	var contact model.Contact

	e := db.Get(&contact, database.Bind("SELECT "+database.ContactColumns+" FROM t_contact where 1=1 and createUser=? and id=?"), userId, id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": e.Error()})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": contact})
}

func UpdateContact(c *fiber.Ctx) error {
	db := database.DBConn
	var contact model.Contact

	if err := c.BodyParser(&contact); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": "error", "message": "参数格式错误", "data": err})
	}

	// 操作日志：更新前取旧记录，和请求体形成改前/改后对照
	var before model.Contact
	if e := db.Get(&before, database.Bind("SELECT "+database.ContactColumns+" FROM t_contact where id=?"), contact.Id); e == nil {
		oplog.SetSnapshot(c, before, contact)
	} else {
		oplog.SetSnapshot(c, nil, contact)
	}

	result, e := db.Exec(database.Bind("update t_contact set realname=?, phone=?, address=? where id=?"), contact.Name, contact.Phone, contact.Address, contact.Id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "修改失败", "data": e})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "修改成功", "data": result})
}
