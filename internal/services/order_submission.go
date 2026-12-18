package services

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"

	"hjq-notebook/internal/database"
	"hjq-notebook/internal/utils"

	"github.com/jmoiron/sqlx"
)

var ErrOrderSubmissionConflict = errors.New("提交编号已用于不同的订单内容，请重新发起提交")

// ClaimOrderSubmission locks the receipt until tx finishes. A nil result marks a
// new submission; the caller must save its order IDs before committing.
func ClaimOrderSubmission(ctx context.Context, tx *sqlx.Tx, userID, requestID string, payload []byte) ([]int64, error) {
	digest := sha256.Sum256(payload)
	hash := hex.EncodeToString(digest[:])
	_, err := tx.ExecContext(ctx, database.Bind(`INSERT INTO t_order_batch (createUser,requestId,payloadHash,orderIds,createTime)
 VALUES (?,?,?,'',?) ON CONFLICT (createUser, requestId) DO NOTHING`), userID, requestID, hash, utils.GetNow())
	if err != nil {
		return nil, err
	}
	var receipt struct {
		Hash string `db:"payloadhash"`
		IDs  string `db:"orderids"`
	}
	err = tx.GetContext(ctx, &receipt, database.Bind(`SELECT payloadHash,orderIds FROM t_order_batch
 WHERE createUser=? AND requestId=? FOR UPDATE`), userID, requestID)
	if err != nil {
		return nil, err
	}
	if receipt.Hash != hash {
		return nil, ErrOrderSubmissionConflict
	}
	if receipt.IDs == "" {
		return nil, nil
	}
	var ids []int64
	if err := json.Unmarshal([]byte(receipt.IDs), &ids); err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, errors.New("订单提交回执缺少订单编号")
	}
	return ids, nil
}

func SaveOrderSubmission(ctx context.Context, tx *sqlx.Tx, userID, requestID string, orderIDs []int64) error {
	ids, err := json.Marshal(orderIDs)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, database.Bind(`UPDATE t_order_batch SET orderIds=? WHERE createUser=? AND requestId=?`), string(ids), userID, requestID)
	return err
}
