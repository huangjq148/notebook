package api

import (
	"fmt"
	"hjq-notebook/internal/database"
	"hjq-notebook/internal/model"
	"hjq-notebook/internal/model/response"
	"hjq-notebook/internal/oplog"
	"hjq-notebook/internal/services"
	"hjq-notebook/internal/utils"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"
)

func handleSearchCondition(c *fiber.Ctx) (string, []interface{}) {
	var paramKeys []string
	var paramValues []interface{}
	userId := utils.GetUserId(c)

	paramKeys = append(paramKeys, "createUser=?")
	paramValues = append(paramValues, userId)

	if c.Query("name") != "" {
		paramKeys = append(paramKeys, "name like ?")
		paramValues = append(paramValues, "%"+c.Query("name")+"%")
	}

	if c.Query("contact") != "" {
		paramKeys = append(paramKeys, "contact like ?")
		paramValues = append(paramValues, "%"+c.Query("contact")+"%")
	}

	if c.Query("startCreateDate") != "" {
		paramKeys = append(paramKeys, "orderTime >= ?")
		paramValues = append(paramValues, c.Query("startCreateDate"))
	}

	if c.Query("endCreateDate") != "" {
		paramKeys = append(paramKeys, "orderTime <= ?")
		paramValues = append(paramValues, c.Query("endCreateDate"))
	}

	if c.Query("status") != "" {
		paramKeys = append(paramKeys, "status like ?")
		paramValues = append(paramValues, "%"+c.Query("status")+"%")
	}

	whereSql := " where 1=1 and " + strings.Join(paramKeys, " and ")

	return whereSql, paramValues
}

// Statistics 统计订单信息
func OrderStatistics(c *fiber.Ctx) error {
	type StatisticsInfo struct {
		BuyMoney  string `db:"buyMoney" json:"buyMoney"`
		SellMoney string `db:"sellMoney" json:"sellMoney"`
		Number    string `db:"number" json:"number"`
		OtherCost string `db:"otherCost" json:"otherCost"`
		// OrderCount 单数（行数），移动端首页汇总条需要
		OrderCount string `db:"orderCount" json:"orderCount"`
	}

	var result StatisticsInfo
	whereSql, paramValues := handleSearchCondition(c)
	db := database.DBConn

	finalSql := "select IFNULL(sum(t.buyPrice*t.number),0) buyMoney,IFNULL(sum(t.sellPrice*t.number),0) sellMoney,IFNULL(sum(t.number),0) number, IFNULL(sum(t.otherCost),0) otherCost, COUNT(1) orderCount from t_order t " + whereSql

	db.Get(&result, finalSql, paramValues...)

	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": result})
}

// CreateOrder 创建订单
func CreateOrder(c *fiber.Ctx) error {
	var order model.Order

	if err := c.BodyParser(&order); err != nil {
		return err
	}

	if err := database.Create(c, "t_order", order); err != nil {
		// 订单没有落库：此时不能写改后快照，否则审计里会出现「不存在的新增」
		return c.JSON(response.Error("创建订单失败"))
	}

	// 操作日志：订单已落库，先记录改后数据再扣库存。
	// 这样即使 OutStock 失败（接口返回失败），也能回溯「创建了什么」。
	oplog.SetSnapshot(c, nil, order)

	if err := OutStock(order.StockId, order.Number); err != nil {
		return c.JSON(response.Error(err.Error()))
	}

	return c.JSON(response.Success(nil, "创建成功"))
}

// RevokeStockOrder 撤销来自库存的订单
func RevokeStockOrder(c *fiber.Ctx) error {
	var oldOrder model.Order
	id := c.Params("id")

	if id != "" {
		intId, err := strconv.Atoi(id)
		if err != nil {
			return c.JSON(response.Error("id 错误"))
		}
		// 查不到旧记录时跳过快照，避免落一条零值快照（{"id":0,...}）误导排查
		if order, e := services.GetOrderById(c, intId); e == nil {
			oldOrder = order

			// 操作日志：撤销即删除订单，记录被删掉的旧订单
			oplog.SetSnapshot(c, oldOrder, nil)
		}
	}

	err := OutStock(oldOrder.StockId, "-"+oldOrder.Number)

	if err != nil {
		return c.JSON(response.Error("更新库存失败"))
	}

	err = services.DeleteOrder(c, id)

	if err != nil {
		return c.JSON(response.Error("删除订单数据失败"))
	}

	return c.JSON(response.Success("", "修改成功"))
}

// QueryOrderList 查询订单列表
//
// 默认走通用分页（条件之间是 AND）。移动端搜索框只有一个输入框，语义是
// 「姓名 或 产品名 命中即可」，因此 keyword 走单独分支，其余参数保持原行为。
func QueryOrderList(c *fiber.Ctx) error {
	if keyword := strings.TrimSpace(c.Query("keyword")); keyword != "" {
		return queryOrderListByKeyword(c, keyword)
	}

	type OrderQueryCondition struct {
		Table           string `table:"t_order"`
		Name            string `db:"name" json:"name" op:"like"`
		Contact         string `db:"contact" json:"contact" op:"like"`
		StartCreateDate string `db:"orderTime" json:"startCreateDate" op:">="`
		EndCreateDate   string `db:"orderTime" json:"endCreateDate" op:"<="`
		Status          string `db:"status" json:"status" op:"="`
	}
	var queryResult []model.Order

	result, e := database.QueryPage(c, &queryResult, OrderQueryCondition{})

	if e != nil {
		return c.JSON(response.Error(e.Error()))
	}

	return c.JSON(response.Success(result, "查询成功"))
}

// queryOrderListByKeyword 按关键字在「姓名 / 产品名」上做 OR 匹配。
// 分页参数与 QueryPage 的约定保持一致，并给 pageSize 加上限，防止一次拉全表。
func queryOrderListByKeyword(c *fiber.Ctx, keyword string) error {
	userId := utils.GetUserId(c)
	pageSize, _ := strconv.Atoi(c.Query("pageSize", "20"))
	current, _ := strconv.Atoi(c.Query("current", "1"))
	if pageSize <= 0 || pageSize > 100 {
		pageSize = 20
	}
	if current <= 0 {
		current = 1
	}

	like := "%" + keyword + "%"
	where := " where createUser=? and (name like ? or contact like ?)"
	args := []interface{}{userId, like, like}

	// 移动端首页的日期档位与搜索框会同时生效，这里不能把日期条件丢掉，
	// 否则「近 7 天 + 搜姓名」会变成搜全部历史。
	if start := strings.TrimSpace(c.Query("startCreateDate")); start != "" {
		where += " and orderTime >= ?"
		args = append(args, start)
	}
	if end := strings.TrimSpace(c.Query("endCreateDate")); end != "" {
		where += " and orderTime <= ?"
		args = append(args, end)
	}

	db := database.DBConn

	orders := []model.Order{}
	pageArgs := append(append([]interface{}{}, args...), (current-1)*pageSize, pageSize)
	if err := db.Select(&orders, "select * from t_order"+where+" order by createTime desc, id desc limit ?,?",
		pageArgs...); err != nil {
		return c.JSON(response.Error("查询失败"))
	}

	var total int
	if err := db.Get(&total, "select count(1) from t_order"+where, args...); err != nil {
		return c.JSON(response.Error("统计失败"))
	}

	return c.JSON(response.Success(fiber.Map{"content": orders, "total": total}, "查询成功"))
}

// DeleteOrder 删除订单
func DeleteOrder(c *fiber.Ctx) error {
	id := c.Params("id")

	// 操作日志：删除前先取旧记录，作为「改前」快照
	var before model.Order
	if e := database.DBConn.Get(&before, "select * from t_order where id=?", id); e == nil {
		oplog.SetSnapshot(c, before, nil)
	}

	error := services.DeleteOrder(c, id)

	if error != nil {
		return c.JSON(response.Error(error.Error()))
	}

	return c.JSON(response.Success(nil, "删除成功"))
}

// GetOrderById 根据 ID 获取订单
func GetOrderById(c *fiber.Ctx) error {
	var order model.Order
	id := c.Params("id")

	intId, err := strconv.Atoi(id)
	if err != nil {
		return c.JSON(fiber.Map{"status": "error", "message": "id 错误"})
	}
	e := database.GetById(c, "t_order", intId, &order)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(response.Error(e.Error()))
	}

	return c.JSON(response.Success(order, "查询成功"))
}

// UpdateOrder 更新订单
func UpdateOrder(c *fiber.Ctx) error {
	var order model.Order

	if err := c.BodyParser(&order); err != nil {
		return c.JSON(response.Error("参数格式错误" + err.Error()))
	}

	// 操作日志：更新前取旧记录，配合请求体形成「改前/改后」对照
	var before model.Order
	if e := database.DBConn.Get(&before, "select * from t_order where id=?", order.Id); e == nil {
		oplog.SetSnapshot(c, before, order)
	} else {
		oplog.SetSnapshot(c, nil, order)
	}

	_, e := database.Update(c, "t_order", order)

	if e != nil {
		fmt.Println("err=", e)
		return c.JSON(response.Error("修改失败"))
	}

	return c.JSON(response.Success("", "修改成功"))
}

// ChangeStatus 修改订单状态
func ChangeStatus(c *fiber.Ctx) error {
	type OrderStatusChange struct {
		Id     string `db:"id" json:"id"`
		Status string `db:"status" json:"status"`
	}
	status := c.Params("status")
	id := c.Params("id")

	var newOrder OrderStatusChange
	newOrder.Id = id
	newOrder.Status = status

	// 操作日志：状态变更同样保留旧值
	var before model.Order
	if e := database.DBConn.Get(&before, "select * from t_order where id=?", id); e == nil {
		oplog.SetSnapshot(c, before, newOrder)
	}

	_, e := database.UpdateEntity(c, "t_order", newOrder)

	if e != nil {
		fmt.Println("err=", e.Error())
		return c.JSON(response.Error("修改失败"))
	}

	return c.JSON(response.Success("", "修改成功"))
}

// QueryContactsByOrders 查询订单联系人
func QueryContactsByOrders(c *fiber.Ctx) error {
	result := []string{}
	sql := "select DISTINCT contact from t_order where createUser=?"
	userId := utils.GetUserId(c)

	database.QueryListBySql(sql, &result, userId)
	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": result})
}

// QueryProductByOrders 查询订单商品
func QueryProductsByOrders(c *fiber.Ctx) error {
	result := []string{}
	sql := "select DISTINCT name from t_order where createUser=?"
	userId := utils.GetUserId(c)

	database.QueryListBySql(sql, &result, userId)
	return c.JSON(fiber.Map{"status": "success", "message": "查询成功", "data": result})
}

// ---------------------------------------------------------------- 移动端联想
//
// 移动端录入页要在「选完产品」后一次性带出上次进价/售价/数量/其他费用，
// 逐个产品查订单会变成 N 次请求，所以这里一次把所有产品的最新成交价拉回来，
// 前端缓存到本地后按产品名查表即可。
//
// recentNameLimit 是单个列表的返回上限：家用账本量级下 500 条足够覆盖
// 常用名称，避免极端情况把整个 t_order 拉成响应体。
const recentNameLimit = 500

// RecentProductPrice 产品最近一次成交的价格与数量
type RecentProductPrice struct {
	Name          string `db:"name" json:"name"`
	BuyPrice      string `db:"buyPrice" json:"buyPrice"`
	SellPrice     string `db:"sellPrice" json:"sellPrice"`
	Number        string `db:"number" json:"number"`
	OtherCost     string `db:"otherCost" json:"otherCost"`
	LastOrderTime string `db:"lastOrderTime" json:"lastOrderTime"`
}

// RecentContact 联系人最近一次下单时间，用于联想列表按最近使用排序
type RecentContact struct {
	Name          string `db:"name" json:"name"`
	LastOrderTime string `db:"lastOrderTime" json:"lastOrderTime"`
}

// QueryRecentProducts 查询产品最近一次成交价（GET /order/products/recent）
//
// 取每个产品名 id 最大（即最近录入）的一条订单；从未下过单但已在 t_product
// 建档的产品，用档案里的默认进价/售价兜底，保证「新产品也能带价」。
func QueryRecentProducts(c *fiber.Ctx) error {
	userId := utils.GetUserId(c)
	items := []RecentProductPrice{}

	// max(id) 而不是 max(createTime)：createTime 在历史数据里可能只到日期，
	// 同一天多条会分不出先后，自增 id 才是稳定的「最后一条」。
	sql := `select o.name,
       IFNULL(o.buyPrice,'') buyPrice,
       IFNULL(o.sellPrice,'') sellPrice,
       IFNULL(o.number,'') number,
       IFNULL(o.otherCost,'0') otherCost,
       IFNULL(o.orderTime,'') lastOrderTime
  from t_order o
  join (select name as keyName, max(id) as maxId
          from t_order
         where createUser=? and name is not null and name<>''
         group by name) latest on latest.maxId = o.id
 where o.createUser=?
 order by o.id desc
 limit ?`

	if err := database.DBConn.Select(&items, sql, userId, userId, recentNameLimit); err != nil {
		return c.JSON(response.Error("查询产品历史价格失败"))
	}

	seen := make(map[string]struct{}, len(items))
	for _, item := range items {
		seen[item.Name] = struct{}{}
	}

	type productRow struct {
		Name      string `db:"name"`
		BuyPrice  string `db:"buyPrice"`
		SellPrice string `db:"sellPrice"`
	}
	products := []productRow{}
	if err := database.DBConn.Select(&products,
		"select name, IFNULL(buyPrice,'') buyPrice, IFNULL(sellPrice,'') sellPrice from t_product where createUser=? and name is not null and name<>''",
		userId); err != nil {
		// 兜底来源失败不影响主流程：历史价已经拿到了
		return c.JSON(response.Success(items, "查询成功"))
	}

	for _, product := range products {
		if _, ok := seen[product.Name]; ok {
			continue
		}
		items = append(items, RecentProductPrice{
			Name:      product.Name,
			BuyPrice:  product.BuyPrice,
			SellPrice: product.SellPrice,
			Number:    "1",
			OtherCost: "0",
		})
	}

	return c.JSON(response.Success(items, "查询成功"))
}

// QueryRecentContacts 查询联系人最近一次下单时间（GET /order/contacts/recent）
func QueryRecentContacts(c *fiber.Ctx) error {
	userId := utils.GetUserId(c)
	items := []RecentContact{}

	sql := `select o.contact as name, IFNULL(o.orderTime,'') lastOrderTime
  from t_order o
  join (select contact as keyName, max(id) as maxId
          from t_order
         where createUser=? and contact is not null and contact<>''
         group by contact) latest on latest.maxId = o.id
 where o.createUser=?
 order by o.id desc
 limit ?`

	if err := database.DBConn.Select(&items, sql, userId, userId, recentNameLimit); err != nil {
		return c.JSON(response.Error("查询联系人失败"))
	}

	return c.JSON(response.Success(items, "查询成功"))
}
