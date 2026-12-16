package services

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jmoiron/sqlx"
	"hjq-notebook/internal/utils"
)

// BatchOrder intentionally excludes IDs, ownership and stock fields. This endpoint
// creates ordinary orders; inventory orders continue to use their existing flow.
type BatchOrder struct {
	Name      string `json:"name"`
	Contact   string `json:"contact"`
	Phone     string `json:"phone"`
	Address   string `json:"address"`
	BuyPrice  string `json:"buyPrice"`
	SellPrice string `json:"sellPrice"`
	Number    string `json:"number"`
	OtherCost string `json:"otherCost"`
	Remark    string `json:"remark"`
	OrderTime string `json:"orderTime"`
}

type BatchOrderResult struct {
	OrderIDs []int64 `json:"orderIds"`
	Replayed bool    `json:"replayed"`
}

type BatchValidationError struct{ Message string }

func (e *BatchValidationError) Error() string { return e.Message }

var batchRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
var batchNumberPattern = regexp.MustCompile(`^[0-9]{1,12}(\.[0-9]{1,4})?$`)

func validateBatch(requestID string, orders []BatchOrder) error {
	invalid := func(message string) error { return &BatchValidationError{message} }
	if !batchRequestIDPattern.MatchString(requestID) {
		return invalid("缺少有效的提交编号")
	}
	if len(orders) < 1 || len(orders) > 500 {
		return invalid("每批应包含 1 到 500 行商品")
	}
	for i, order := range orders {
		rowError := func(message string) error { return invalid(fmt.Sprintf("第 %d 行：%s", i+1, message)) }
		if strings.TrimSpace(order.Name) == "" || strings.TrimSpace(order.Contact) == "" {
			return rowError("商品名和客户姓名不能为空")
		}
		for _, field := range []struct {
			label, value string
			max          int
		}{
			{"商品名", order.Name, 100}, {"客户姓名", order.Contact, 100}, {"电话", order.Phone, 15},
			{"地址", order.Address, 100}, {"备注", order.Remark, 255},
		} {
			if utf8.RuneCountInString(field.value) > field.max {
				return rowError(field.label + "过长")
			}
		}
		if _, err := time.Parse("2006-01-02", order.OrderTime); err != nil {
			return rowError("日期格式应为 YYYY-MM-DD")
		}
		for _, field := range []struct {
			label, value string
			max          int
		}{
			{"进价", order.BuyPrice, 20}, {"售价", order.SellPrice, 20}, {"数量", order.Number, 20}, {"其他费用", order.OtherCost, 10},
		} {
			if !batchNumberPattern.MatchString(field.value) || len(field.value) > field.max {
				return rowError(field.label + "应为非负数字，最多四位小数，且不能超过字段长度")
			}
		}
		number, _ := strconv.ParseFloat(order.Number, 64)
		if number <= 0 {
			return rowError("数量必须大于零")
		}
	}
	return nil
}

// CreateOrdersBatch serializes identical request IDs through an InnoDB unique
// key lock. The receipt and every order commit together, including on retry after
// an ambiguous network/commit error. Different users have independent keys.
func CreateOrdersBatch(ctx context.Context, db *sqlx.DB, userID, requestID string, orders []BatchOrder) (BatchOrderResult, error) {
	result := BatchOrderResult{}
	if err := validateBatch(requestID, orders); err != nil {
		return result, err
	}
	payload, err := json.Marshal(orders)
	if err != nil {
		return result, err
	}
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	orderIDs, err := ClaimOrderSubmission(ctx, tx, userID, requestID, payload)
	if err != nil {
		return result, err
	}
	if orderIDs != nil {
		return BatchOrderResult{OrderIDs: orderIDs, Replayed: true}, nil
	}
	result.OrderIDs = make([]int64, 0, len(orders))
	for _, order := range orders {
		inserted, err := tx.ExecContext(ctx, `INSERT INTO t_order
 (name,contact,phone,address,buyPrice,sellPrice,number,otherCost,remark,orderTime,status,stockId,createUser,createTime)
 VALUES (?,?,?,?,?,?,?,?,?,?,'1',0,?,?)`, order.Name, order.Contact, order.Phone, order.Address, order.BuyPrice, order.SellPrice, order.Number, order.OtherCost, order.Remark, order.OrderTime, userID, utils.GetNow())
		if err != nil {
			return BatchOrderResult{}, err
		}
		id, err := inserted.LastInsertId()
		if err != nil {
			return BatchOrderResult{}, err
		}
		result.OrderIDs = append(result.OrderIDs, id)
	}
	if err := SaveOrderSubmission(ctx, tx, userID, requestID, result.OrderIDs); err != nil {
		return BatchOrderResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return BatchOrderResult{}, err
	}
	return result, nil
}
