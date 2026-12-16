package api

import (
	"fmt"
	"hjq-notebook/internal/database"
	"hjq-notebook/internal/model"
	"hjq-notebook/internal/model/response"
	"hjq-notebook/internal/oplog"
	"hjq-notebook/internal/utils"
	"log"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"
)

const orderColumns = `id, COALESCE(name,'') AS name, COALESCE(contact,'') AS contact, phone, address,
	COALESCE(buyPrice,'') AS buyPrice, COALESCE(sellPrice,'') AS sellPrice, COALESCE(number,'') AS number,
	otherCost, remark, COALESCE(status,'') AS status, COALESCE(stockId,0) AS stockId,
	COALESCE(orderTime,'') AS orderTime, createUser, updateUser, createTime, updateTime`

const orderSnapshotSQL = "SELECT " + orderColumns + " FROM t_order WHERE id=? AND createUser=?"

func orderSearchCondition(c *fiber.Ctx, userID string) (string, []interface{}) {
	conditions := []string{"createUser=?"}
	args := []interface{}{userID}

	for _, filter := range []struct {
		query, condition string
		contains         bool
	}{
		{"name", "name LIKE ?", true},
		{"contact", "contact LIKE ?", true},
		{"startCreateDate", "orderTime >= ?", false},
		{"endCreateDate", "orderTime <= ?", false},
		{"status", "status = ?", false},
	} {
		if value := strings.TrimSpace(c.Query(filter.query)); value != "" {
			if filter.contains {
				value = "%" + value + "%"
			}
			conditions = append(conditions, filter.condition)
			args = append(args, value)
		}
	}

	if keyword := strings.TrimSpace(c.Query("keyword")); keyword != "" {
		like := "%" + keyword + "%"
		conditions = append(conditions, "(name LIKE ? OR contact LIKE ?)")
		args = append(args, like, like)
	}

	return " WHERE " + strings.Join(conditions, " AND "), args
}

type orderStatistics struct {
	BuyMoney        string `db:"buyMoney" json:"buyMoney"`
	SellMoney       string `db:"sellMoney" json:"sellMoney"`
	Number          string `db:"number" json:"number"`
	OtherCost       string `db:"otherCost" json:"otherCost"`
	SettlementMoney string `db:"settlementMoney" json:"settlementMoney"`
	Profit          string `db:"profit" json:"profit"`
	OrderCount      string `db:"orderCount" json:"orderCount"`
}

func OrderStatistics(c *fiber.Ctx) error {
	where, args := orderSearchCondition(c, utils.GetUserId(c))
	// 明细金额按分舍入后相加，与客户账单上每一行对得上。
	const query = `SELECT
		COALESCE(SUM(ROUND(cost, 2)), 0) AS buyMoney,
		COALESCE(SUM(ROUND(sales, 2)), 0) AS sellMoney,
		COALESCE(SUM(quantity), 0) AS number,
		COALESCE(SUM(ROUND(fee, 2)), 0) AS otherCost,
		COALESCE(SUM(ROUND(sales + fee, 2)), 0) AS settlementMoney,
		COALESCE(SUM(ROUND(sales - cost - fee, 2)), 0) AS profit,
		COUNT(*) AS orderCount
	FROM (
		SELECT buy * quantity AS cost, sell * quantity AS sales, quantity, fee
		FROM (
			SELECT
				COALESCE(CAST(NULLIF(TRIM(buyPrice), '') AS DECIMAL(30, 10)), 0) AS buy,
				COALESCE(CAST(NULLIF(TRIM(sellPrice), '') AS DECIMAL(30, 10)), 0) AS sell,
				COALESCE(CAST(NULLIF(TRIM(number), '') AS DECIMAL(30, 10)), 0) AS quantity,
				COALESCE(CAST(NULLIF(TRIM(otherCost), '') AS DECIMAL(30, 10)), 0) AS fee
			FROM t_order`

	var result orderStatistics
	if err := database.DBConn.Get(&result, query+where+") AS order_values) AS order_amounts", args...); err != nil {
		log.Printf("订单汇总查询失败: %v", err)
		return c.JSON(response.Error("订单汇总查询失败"))
	}
	return c.JSON(response.Success(result, "查询成功"))
}

// QueryOrderList 查询订单明细，筛选条件与汇总共用。
func QueryOrderList(c *fiber.Ctx) error {
	defaultPageSize := 10
	if strings.TrimSpace(c.Query("keyword")) != "" {
		defaultPageSize = 20
	}
	pageSize, _ := strconv.Atoi(c.Query("pageSize"))
	if pageSize < 1 || pageSize > 100 {
		pageSize = defaultPageSize
	}
	current, _ := strconv.Atoi(c.Query("current"))
	if current < 1 {
		current = 1
	}

	where, args := orderSearchCondition(c, utils.GetUserId(c))
	db := database.DBConn
	var total int
	if err := db.Get(&total, "SELECT COUNT(*) FROM t_order"+where, args...); err != nil {
		return c.JSON(response.Error("订单条数查询失败"))
	}

	orders := []model.Order{}
	if total > 0 && current <= (total-1)/pageSize+1 {
		if err := db.Select(&orders, "SELECT "+orderColumns+" FROM t_order"+where+
			" ORDER BY createTime DESC, id DESC LIMIT ?, ?", append(args, (current-1)*pageSize, pageSize)...); err != nil {
			return c.JSON(response.Error("订单列表查询失败"))
		}
	}

	return c.JSON(response.Success(fiber.Map{"content": orders, "total": total}, "查询成功"))
}

// GetOrderById 根据 ID 获取订单
func GetOrderById(c *fiber.Ctx) error {
	var order model.Order
	id := c.Params("id")

	intId, err := strconv.Atoi(id)
	if err != nil {
		return c.JSON(fiber.Map{"status": "error", "message": "id 错误"})
	}
	if err := database.DBConn.Get(&order, orderSnapshotSQL, intId, utils.GetUserId(c)); err != nil {
		return c.JSON(response.Error("查找不到数据"))
	}

	return c.JSON(response.Success(order, "查询成功"))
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
	orderID, err := strconv.Atoi(id)
	if err != nil {
		return c.JSON(response.Error("id 错误"))
	}
	var before model.Order
	if e := database.GetById(c, "t_order", orderID, &before); e == nil {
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
