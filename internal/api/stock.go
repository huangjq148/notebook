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

const stockSnapshotSql = "SELECT " + database.StockColumns + " FROM t_stock WHERE id=?"

type StockQueryCondition struct {
	Table string `table:"t_stock"`
	Name  string `db:"name" json:"name" op:"like"`
}

func CreateStock(c *fiber.Ctx) error {
	db := database.DBConn
	var stock model.Stock
	userId := utils.GetUserId(c)

	if err := c.BodyParser(&stock); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": "error", "message": "参数格式错误", "data": err})
	}

	var id int64
	e := db.Get(&id, database.Bind("insert into t_stock(name, buyPrice,sellPrice, number, createTime,createUser) values(?,?,?,?,?,?) RETURNING id"),
		stock.Name, stock.BuyPrice, stock.SellPrice, stock.Number, time.Now().Format("2006-01-02"), userId)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": e.Error()})
	}

	// 操作日志：新增只记改后数据；能拿到自增主键就把它作为目标 ID
	oplog.SetSnapshot(c, nil, stock)
	oplog.SetTargetID(c, id)

	return c.JSON(fiber.Map{"status": "success", "message": "保存成功", "data": fiber.Map{"id": id}})
}

// Statistics 统计订单信息
func Statistics(c *fiber.Ctx) error {
	type StatisticsInfo struct {
		BuyMoney  string `db:"buymoney" json:"buyMoney"`
		SellMoney string `db:"sellmoney" json:"sellMoney"`
		Number    string `db:"number" json:"number"`
	}

	var result StatisticsInfo
	userId := utils.GetUserId(c)

	tableName, whereSql, conditions := database.GenerateSql(c, StockQueryCondition{})

	sql := "select COALESCE(sum(notebook_number(buyPrice) * number),0) buyMoney,COALESCE(sum(notebook_number(sellPrice) * number),0) sellMoney, COALESCE(sum(number),0) number from " + tableName + " where createUser=? " + whereSql

	db := database.DBConn

	if e := db.Get(&result, database.Bind(sql), append([]interface{}{userId}, conditions...)...); e != nil {
		return c.JSON(fiber.Map{"status": "fail", "message": "查询失败"})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": result})
}

func QueryStockList(c *fiber.Ctx) error {
	var queryResult []model.Stock

	result, e := database.QueryPage(c, &queryResult, database.StockColumns, StockQueryCondition{})

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "参数格式错误"})
	}

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": e.Error()})
	}

	return c.JSON(response.Success(result, "查询成功"))
}

func DeleteStock(c *fiber.Ctx) error {
	db := database.DBConn
	id := c.Params("id")
	userId := utils.GetUserId(c)

	// 操作日志：删除前保留旧库存
	var before model.Stock
	if e := db.Get(&before, database.Bind(stockSnapshotSql), id); e == nil {
		oplog.SetSnapshot(c, before, nil)
	}

	result, e := db.Exec(database.Bind("delete from t_stock where 1=1 and createUser=? and id=?"), userId, id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "参数格式错误"})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "保存成功", "data": result})
}

func GetStockById(c *fiber.Ctx) error {
	db := database.DBConn
	id := c.Params("id")
	userId := utils.GetUserId(c)
	var stock model.Stock

	e := db.Get(&stock, database.Bind("SELECT "+database.StockColumns+" FROM t_stock where 1=1 and createUser=? and id=?"), userId, id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": e.Error()})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": stock})
}

func UpdateStock(c *fiber.Ctx) error {
	db := database.DBConn
	var stock model.Stock

	if err := c.BodyParser(&stock); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": "error", "message": "参数格式错误", "data": err})
	}

	//database.GetById(stock)

	// 操作日志：更新前取旧记录，和请求体形成改前/改后对照
	var before model.Stock
	if e := db.Get(&before, database.Bind(stockSnapshotSql), stock.Id); e == nil {
		oplog.SetSnapshot(c, before, stock)
	} else {
		oplog.SetSnapshot(c, nil, stock)
	}

	result, e := db.Exec(database.Bind("update t_stock set name=?, buyPrice=?, sellPrice=?, number=? where id=?"), stock.Name, stock.BuyPrice, stock.SellPrice, stock.Number, stock.Id)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(fiber.Map{"status": "error", "message": "修改失败", "data": e})
	}

	return c.JSON(fiber.Map{"status": "success", "message": "修改成功", "data": result})
}
