package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"time"

	"hjq-notebook/internal/database"
	"hjq-notebook/internal/model"
	"hjq-notebook/internal/model/response"
	"hjq-notebook/internal/oplog"
	"hjq-notebook/internal/services"
	"hjq-notebook/internal/utils"

	"github.com/gofiber/fiber/v2"
	"github.com/jmoiron/sqlx"
)

var (
	errOrderNotFound         = errors.New("订单不存在或无权操作")
	errStockUnavailable      = errors.New("关联库存不存在或不可用")
	errStockInsufficient     = errors.New("库存不足，请刷新后重试")
	errStockOrderRequired    = errors.New("该订单不属于库存出库单")
	errStockLinkChange       = errors.New("订单不能更换关联库存")
	errStockQuantity         = errors.New("库存订单数量必须大于零，且最多两位小数")
	errLegacyStockQuantity   = errors.New("原订单数量无效，无法调整库存")
	errStockQuantityStorage  = errors.New("库存数量超出当前存储精度，无法保存")
	stockOrderRequestID      = regexp.MustCompile(`^[a-f0-9]{32}$`)
	stockOrderQuantityFormat = regexp.MustCompile(`^[+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$`)
)

func orderTransaction(c *fiber.Ctx, write func(context.Context, *sqlx.Tx) error) error {
	ctx, cancel := context.WithTimeout(c.UserContext(), 25*time.Second)
	defer cancel()
	tx, err := database.DBConn.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := write(ctx, tx); err != nil {
		return err
	}
	return tx.Commit()
}

func orderWriteError(c *fiber.Ctx, err error, fallback string) error {
	switch err {
	case errOrderNotFound, errStockUnavailable, errStockInsufficient, errStockOrderRequired,
		errStockLinkChange, errStockQuantity, errLegacyStockQuantity, errStockQuantityStorage:
		return c.JSON(response.Error(err.Error()))
	default:
		log.Printf("%s: %v", fallback, err)
		return c.JSON(response.Error(fallback))
	}
}

// The inventory column stores two decimal places. For old orders, round the
// recorded quantity to inventory precision when calculating a reversal.
func inventoryQuantity(value string, legacy bool) (*big.Rat, error) {
	value = strings.TrimSpace(value)
	if len(value) <= 20 && stockOrderQuantityFormat.MatchString(value) {
		quantity, ok := new(big.Rat).SetString(value)
		if ok && quantity.Sign() > 0 {
			rounded, _ := new(big.Rat).SetString(quantity.FloatString(2))
			if legacy || rounded.Cmp(quantity) == 0 {
				return rounded, nil
			}
		}
	}
	if legacy {
		return nil, errLegacyStockQuantity
	}
	return nil, errStockQuantity
}

func changeInventory(tx *sqlx.Tx, userID string, stockID int, delta *big.Rat) error {
	const selectQuantity = "SELECT CAST(number AS DECIMAL(22,2)) FROM t_stock WHERE id=? AND createUser=?"
	var stored sql.NullString
	err := tx.Get(&stored, selectQuantity+" FOR UPDATE", stockID, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return errStockUnavailable
	}
	if err != nil {
		return err
	}
	current, ok := new(big.Rat).SetString(stored.String)
	if !stored.Valid || !ok {
		return errStockUnavailable
	}
	next := new(big.Rat).Add(current, delta)
	if delta.Sign() < 0 && next.Sign() < 0 {
		return errStockInsufficient
	}
	if delta.Sign() == 0 {
		return nil
	}
	nextQuantity := next.FloatString(2)
	if _, err := tx.Exec("UPDATE t_stock SET number=? WHERE id=? AND createUser=?", nextQuantity, stockID, userID); err != nil {
		return err
	}
	// Re-read because FLOAT may silently round away a change for large values.
	if err := tx.Get(&stored, selectQuantity, stockID, userID); err != nil {
		return err
	}
	if !stored.Valid || stored.String != nextQuantity {
		return errStockQuantityStorage
	}
	return nil
}

func lockOrder(tx *sqlx.Tx, userID string, id int) (model.Order, error) {
	var order model.Order
	err := tx.Get(&order, orderSnapshotSQL+" FOR UPDATE", id, userID)
	if errors.Is(err, sql.ErrNoRows) {
		err = errOrderNotFound
	}
	return order, err
}

func CreateOrder(c *fiber.Ctx) error {
	var order model.Order
	if err := c.BodyParser(&order); err != nil {
		return c.JSON(response.Error("订单格式错误"))
	}
	if order.StockId < 0 {
		return c.JSON(response.Error(errStockUnavailable.Error()))
	}

	// Ordinary orders have no inventory to change.
	if order.StockId == 0 {
		result, err := database.CreateWith(c, database.DBConn, "t_order", order)
		if err != nil {
			return orderWriteError(c, err, "创建订单失败")
		}
		if id, err := result.LastInsertId(); err == nil {
			order.Id = int(id)
			oplog.SetTargetID(c, id)
		}
		oplog.SetSnapshot(c, nil, order)
		return c.JSON(response.Success(nil, "创建成功"))
	}

	quantity, err := inventoryQuantity(order.Number, false)
	if err != nil {
		return orderWriteError(c, err, "出库失败")
	}
	var payload []byte
	requestID := c.Get("Idempotency-Key")
	if requestID != "" {
		if !stockOrderRequestID.MatchString(requestID) {
			return c.Status(fiber.StatusBadRequest).JSON(response.Error("出库提交编号无效"))
		}
		var fields map[string]interface{}
		if err := c.BodyParser(&fields); err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(response.Error("订单格式错误"))
		}
		payload, err = json.Marshal(fields)
		if err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(response.Error("订单格式错误"))
		}
		// Batch request IDs cannot contain a colon.
		requestID = "stock:" + requestID
	}

	userID := utils.GetUserId(c)
	var replayed bool
	err = orderTransaction(c, func(ctx context.Context, tx *sqlx.Tx) error {
		if requestID != "" {
			ids, err := services.ClaimOrderSubmission(ctx, tx, userID, requestID, payload)
			if err != nil {
				return err
			}
			if len(ids) != 0 {
				order.Id = int(ids[0])
				replayed = true
				return nil
			}
		}
		if err := changeInventory(tx, userID, order.StockId, quantity.Neg(quantity)); err != nil {
			return err
		}
		result, err := database.CreateWith(c, tx, "t_order", order)
		if err != nil {
			return err
		}
		id, err := result.LastInsertId()
		if err != nil {
			return err
		}
		order.Id = int(id)
		if requestID != "" {
			return services.SaveOrderSubmission(ctx, tx, userID, requestID, []int64{id})
		}
		return nil
	})
	if errors.Is(err, services.ErrOrderSubmissionConflict) {
		return c.Status(fiber.StatusConflict).JSON(response.Error("这次出库已按原内容保存，请核对订单后再新建"))
	}
	if err != nil {
		return orderWriteError(c, err, "出库失败")
	}
	oplog.SetTargetID(c, order.Id)
	if !replayed {
		oplog.SetSnapshot(c, nil, order)
	}
	if requestID != "" {
		return c.JSON(response.Success(fiber.Map{"orderId": order.Id, "replayed": replayed}, "创建成功"))
	}
	return c.JSON(response.Success(nil, "创建成功"))
}

func DeleteOrder(c *fiber.Ctx) error {
	return removeOrder(c, false)
}

func RevokeStockOrder(c *fiber.Ctx) error {
	return removeOrder(c, true)
}

func removeOrder(c *fiber.Ctx, requireStock bool) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.JSON(response.Error("订单 ID 错误"))
	}
	userID := utils.GetUserId(c)
	var before model.Order
	err = orderTransaction(c, func(_ context.Context, tx *sqlx.Tx) error {
		order, err := lockOrder(tx, userID, id)
		if err != nil {
			return err
		}
		before = order
		if order.StockId > 0 {
			quantity, err := inventoryQuantity(order.Number, true)
			if err != nil {
				return err
			}
			if err := changeInventory(tx, userID, order.StockId, quantity); err != nil {
				return err
			}
		} else if requireStock {
			return errStockOrderRequired
		}
		_, err = tx.Exec("DELETE FROM t_order WHERE id=? AND createUser=?", id, userID)
		return err
	})
	if err != nil {
		return orderWriteError(c, err, "删除订单失败")
	}
	oplog.SetSnapshot(c, before, nil)
	if before.StockId > 0 {
		return c.JSON(response.Success(nil, "撤销出库成功"))
	}
	return c.JSON(response.Success(nil, "删除成功"))
}

func UpdateOrder(c *fiber.Ctx) error {
	var order model.Order
	var patch struct {
		Number  json.RawMessage `json:"number"`
		StockID json.RawMessage `json:"stockId"`
	}
	if err := c.BodyParser(&order); err != nil {
		return c.JSON(response.Error("订单格式错误"))
	}
	if err := c.BodyParser(&patch); err != nil {
		return c.JSON(response.Error("订单格式错误"))
	}
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 || order.Id != id {
		return c.JSON(response.Error("订单 ID 不一致"))
	}
	userID := utils.GetUserId(c)
	var before, after model.Order
	err = orderTransaction(c, func(_ context.Context, tx *sqlx.Tx) error {
		previous, err := lockOrder(tx, userID, id)
		if err != nil {
			return err
		}
		before = previous
		if patch.StockID != nil && order.StockId != before.StockId {
			return errStockLinkChange
		}
		if before.StockId > 0 && patch.Number != nil && order.Number != before.Number {
			quantity, err := inventoryQuantity(order.Number, false)
			if err != nil {
				return err
			}
			previousQuantity, err := inventoryQuantity(before.Number, true)
			if err != nil {
				return err
			}
			if delta := quantity.Sub(previousQuantity, quantity); delta.Sign() != 0 {
				if err := changeInventory(tx, userID, before.StockId, delta); err != nil {
					return err
				}
			}
		}
		if err := database.UpdateOwned(c, tx, "t_order", order); err != nil {
			return err
		}
		return tx.Get(&after, orderSnapshotSQL, id, userID)
	})
	if err != nil {
		return orderWriteError(c, err, "订单修改失败")
	}
	oplog.SetSnapshot(c, before, after)
	return c.JSON(response.Success("", "修改成功"))
}
