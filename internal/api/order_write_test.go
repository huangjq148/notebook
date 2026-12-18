package api

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	"hjq-notebook/internal/database"
	"hjq-notebook/migrations"

	"context"
	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt"
	"net/url"
)

func TestInventoryQuantity(t *testing.T) {
	for _, tc := range []struct {
		input  string
		legacy bool
		want   string
	}{
		{"0", false, ""},
		{"-1", false, ""},
		{"1x", true, ""},
		{"0.005", false, ""},
		{"0.005", true, "0.01"},
		{".0200", false, "0.02"},
		{" 2.750 ", false, "2.75"},
	} {
		got, err := inventoryQuantity(tc.input, tc.legacy)
		if tc.want == "" {
			if err == nil {
				t.Errorf("inventoryQuantity(%q, %v) accepted invalid input", tc.input, tc.legacy)
			}
		} else if err != nil || got.FloatString(2) != tc.want {
			t.Errorf("inventoryQuantity(%q, %v) = %v, %v; want %s", tc.input, tc.legacy, got, err, tc.want)
		}
	}
}

func TestStockOrderTransactionsPostgres(t *testing.T) {
	dsn := os.Getenv("NOTEBOOK_ORDER_TEST_POSTGRES_URL")
	if dsn == "" {
		t.Skip("set NOTEBOOK_ORDER_TEST_POSTGRES_URL to a disposable local PostgreSQL instance")
	}
	testURL, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	server, err := database.OpenPostgres(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Close() })

	var random [8]byte
	if _, err := rand.Read(random[:]); err != nil {
		t.Fatal(err)
	}
	dbName := "notebook_order_test_" + hex.EncodeToString(random[:])
	testURL.Path = "/" + dbName
	if _, err := server.Exec("CREATE DATABASE " + dbName); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := server.Exec("DROP DATABASE " + dbName); err != nil {
			t.Error(err)
		}
	})
	db, err := database.OpenPostgres(testURL.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	original := database.DBConn
	database.DBConn = db
	t.Cleanup(func() { database.DBConn = original })
	t.Setenv("ADMIN_INIT_PASSWORD", "postgres-test-password")
	if err := migrations.Up(context.Background(), db.DB); err != nil {
		t.Fatal(err)
	}
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE FUNCTION fail_write() RETURNS trigger LANGUAGE plpgsql
		AS $$ BEGIN RAISE EXCEPTION 'test write failure'; END $$`)
	exec("INSERT INTO t_stock (id, name, number, createUser) VALUES (1,'测试库存',10,7),(2,'其他账户库存',10,8),(3,'大库存',1000000,7)")

	t.Setenv("SECRET", "test-token-key")
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"user_id": "7"}).SignedString([]byte("test-token-key"))
	if err != nil {
		t.Fatal(err)
	}
	app := fiber.New()
	app.Post("/order", CreateOrder)
	app.Get("/order/statistics", OrderStatistics)
	app.Patch("/order/:id", UpdateOrder)
	app.Delete("/order/revoke/stock/:id", RevokeStockOrder)
	app.Delete("/order/:id", DeleteOrder)

	assertEmptySummary := func(query string) {
		t.Helper()
		req := httptest.NewRequest("GET", "/order/statistics"+query, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result struct {
			Status string          `json:"status"`
			Data   orderStatistics `json:"data"`
		}
		if err := json.NewDecoder(res.Body).Decode(&result); err != nil {
			t.Fatal(err)
		}
		if result.Status != "success" {
			t.Fatalf("empty statistics failed: %#v", result)
		}
		d := result.Data
		for _, value := range []string{d.BuyMoney, d.SellMoney, d.OtherCost, d.SettlementMoney, d.Number, d.Profit, d.OrderCount} {
			number, ok := new(big.Rat).SetString(value)
			if !ok || number.Sign() != 0 {
				t.Fatalf("expected numeric zero for all empty statistics, got %#v", d)
			}
		}
	}
	assertEmptySummary("")
	type outcome struct {
		Status  string `json:"status"`
		Message string `json:"message"`
		Data    struct {
			OrderID  int  `json:"orderId"`
			Replayed bool `json:"replayed"`
		} `json:"data"`
		code int
		err  error
	}
	request := func(method, path, body string, requestIDs ...string) outcome {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		if len(requestIDs) != 0 {
			req.Header.Set("Idempotency-Key", requestIDs[0])
		}
		res, err := app.Test(req, 10000)
		if err != nil {
			return outcome{err: err}
		}
		defer res.Body.Close()
		var envelope struct {
			Status  string          `json:"status"`
			Message string          `json:"message"`
			Data    json.RawMessage `json:"data"`
		}
		err = json.NewDecoder(res.Body).Decode(&envelope)
		result := outcome{Status: envelope.Status, Message: envelope.Message, code: res.StatusCode, err: err}
		if err == nil && envelope.Status == "success" && method == "POST" {
			result.err = json.Unmarshal(envelope.Data, &result.Data)
		}
		return result
	}
	verify := func(result outcome, want string) {
		t.Helper()
		if result.err != nil || result.Status != want {
			t.Fatalf("got %#v, expected %s", result, want)
		}
	}
	concurrent := func(first, second func() outcome) (outcome, outcome) {
		results := make(chan outcome, 2)
		start := make(chan struct{})
		go func() { <-start; results <- first() }()
		go func() { <-start; results <- second() }()
		close(start)
		return <-results, <-results
	}
	verifySingleSuccess := func(a, b outcome) {
		t.Helper()
		if a.Status == "success" {
			a, b = b, a
		}
		verify(a, "error")
		verify(b, "success")
	}
	assertStock := func(id int, want string, orderCount int) {
		t.Helper()
		var got string
		var count int
		if err := db.Get(&got, "SELECT CAST(number AS DECIMAL(22,2)) FROM t_stock WHERE id=$1", id); err != nil {
			t.Fatal(err)
		}
		if err := db.Get(&count, "SELECT COUNT(*) FROM t_order"); err != nil {
			t.Fatal(err)
		}
		if got != want || count != orderCount {
			t.Fatalf("stock %d = %s and %d orders, want %s and %d orders", id, got, count, want, orderCount)
		}
	}
	create := func(stockID, quantity string) outcome {
		return request("POST", "/order", `{"name":"测试","number":"`+quantity+`","stockId":`+stockID+`}`)
	}

	exec("CREATE TRIGGER fail_order_insert BEFORE INSERT ON t_order FOR EACH ROW EXECUTE FUNCTION fail_write()")
	verify(create("1", "6"), "error")
	assertStock(1, "10.00", 0)
	exec("DROP TRIGGER fail_order_insert ON t_order")

	verify(create("2", "1"), "error")
	assertStock(2, "10.00", 0)
	verify(create("3", "0.01"), "success")
	assertStock(3, "999999.99", 1)
	var largeStockOrderID int
	if err := db.Get(&largeStockOrderID, "SELECT id FROM t_order WHERE stockid=3"); err != nil {
		t.Fatal(err)
	}
	verify(request("DELETE", "/order/revoke/stock/"+strconv.Itoa(largeStockOrderID), ""), "success")
	assertStock(3, "1000000.00", 0)

	ship := func() outcome { return create("1", "6") }
	verifySingleSuccess(concurrent(ship, ship))
	assertStock(1, "4.00", 1)
	assertEmptySummary("?keyword=no-match")

	var id int
	if err := db.Get(&id, "SELECT id FROM t_order"); err != nil {
		t.Fatal(err)
	}
	idText := strconv.Itoa(id)
	edit := func(quantity string) outcome {
		return request("PATCH", "/order/"+idText, `{"id":`+idText+`,"number":"`+quantity+`"}`)
	}
	exec("CREATE TRIGGER fail_order_edit BEFORE UPDATE ON t_order FOR EACH ROW EXECUTE FUNCTION fail_write()")
	verify(edit("8"), "error")
	assertStock(1, "4.00", 1)
	exec("DROP TRIGGER fail_order_edit ON t_order")
	verify(edit("8"), "success")
	verify(edit("10.01"), "error")
	assertStock(1, "2.00", 1)

	revoke := func() outcome { return request("DELETE", "/order/revoke/stock/"+idText, "") }
	remove := func() outcome { return request("DELETE", "/order/"+idText, "") }
	exec("CREATE TRIGGER fail_order_delete BEFORE DELETE ON t_order FOR EACH ROW EXECUTE FUNCTION fail_write()")
	verify(revoke(), "error")
	assertStock(1, "2.00", 1)
	exec("DROP TRIGGER fail_order_delete ON t_order")
	verifySingleSuccess(concurrent(revoke, remove))
	assertStock(1, "10.00", 0)
	requestID := "0123456789abcdef0123456789abcdef"
	submit := func(quantity string) outcome {
		return request("POST", "/order", `{"name":"重试测试","number":"`+quantity+`","stockId":1}`, requestID)
	}
	exec("CREATE TRIGGER fail_order_receipt BEFORE UPDATE ON t_order_batch FOR EACH ROW EXECUTE FUNCTION fail_write()")
	verify(submit("9"), "error")
	assertStock(1, "10.00", 0)
	exec("DROP TRIGGER fail_order_receipt ON t_order_batch")

	resubmit := func() outcome { return submit("10") }
	first, second := concurrent(resubmit, resubmit)
	verify(first, "success")
	verify(second, "success")
	if first.Data.OrderID == 0 || first.Data.OrderID != second.Data.OrderID || first.Data.Replayed == second.Data.Replayed {
		t.Fatalf("expected one persisted order and one replay, got %#v and %#v", first, second)
	}
	assertStock(1, "0.00", 1)

	conflict := submit("9")
	verify(conflict, "error")
	if conflict.code != 409 {
		t.Fatalf("expected HTTP 409 on changed content, got %d", conflict.code)
	}
	removed := request("DELETE", "/order/revoke/stock/"+strconv.Itoa(first.Data.OrderID), "")
	verify(removed, "success")
	replay := resubmit()
	verify(replay, "success")
	if !replay.Data.Replayed || replay.Data.OrderID != first.Data.OrderID {
		t.Fatalf("replaying a revoked order created a new shipment: %#v", replay)
	}
	assertStock(1, "10.00", 0)

}
