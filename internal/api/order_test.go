package api

import (
	"encoding/json"
	"hjq-notebook/internal/database"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/jmoiron/sqlx"
)

func TestOrderSearchCombinesFiltersWithKeyword(t *testing.T) {
	app := fiber.New()
	app.Get("/", func(c *fiber.Ctx) error {
		where, args := orderSearchCondition(c, "7")
		return c.JSON(struct {
			Where string
			Args  []interface{}
		}{where, args})
	})
	req := httptest.NewRequest("GET", "/?name=fish&contact=Lee&startCreateDate=2026-12-01&endCreateDate=2026-12-09&status=1&keyword=%20abc%20", nil)
	res, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var got struct {
		Where string
		Args  []string
	}
	if err := json.NewDecoder(res.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	wantWhere := " WHERE createUser=? AND name ILIKE ? AND contact ILIKE ? AND orderTime >= ? AND orderTime <= ? AND status = ? AND (name ILIKE ? OR contact ILIKE ?)"
	wantArgs := []string{"7", "%fish%", "%Lee%", "2026-12-01", "2026-12-09", "1", "%abc%", "%abc%"}
	if got.Where != wantWhere || !reflect.DeepEqual(got.Args, wantArgs) {
		t.Fatalf("unexpected filter: %#v", got)
	}
}

func TestOrderStatisticsReturnsFailureOnDatabaseError(t *testing.T) {
	db, err := sqlx.Open("pgx", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	original := database.DBConn
	database.DBConn = db
	t.Cleanup(func() { database.DBConn = original })

	app := fiber.New()
	app.Get("/", OrderStatistics)
	res, err := app.Test(httptest.NewRequest("GET", "/", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var result struct {
		Status string `json:"status"`
	}
	if err := json.NewDecoder(res.Body).Decode(&result); err != nil {
		t.Fatal(err)
	}
	if result.Status != "error" {
		t.Fatalf("expected an error response, got %q", result.Status)
	}
}
