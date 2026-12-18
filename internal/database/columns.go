package database

// The API uses strings for these fields. Preserve SQL NULL in storage and
// provide an empty string when reading legacy rows with missing values.
const (
	auditColumns = "COALESCE(createUser,0) AS createUser, updateUser, createTime, updateTime"

	OrderColumns = `id, COALESCE(name,'') AS name, COALESCE(contact,'') AS contact, phone, address,
		COALESCE(buyPrice,'') AS buyPrice, COALESCE(sellPrice,'') AS sellPrice, COALESCE(number,'') AS number,
		otherCost, remark, COALESCE(status,'') AS status, COALESCE(stockId,0) AS stockId,
		COALESCE(orderTime,'') AS orderTime, ` + auditColumns

	ProductColumns = "id, COALESCE(name,'') AS name, COALESCE(buyPrice,'') AS buyPrice, COALESCE(sellPrice,'') AS sellPrice, " + auditColumns
	StockColumns   = "id, COALESCE(name,'') AS name, COALESCE(buyPrice,'') AS buyPrice, COALESCE(sellPrice,'') AS sellPrice, COALESCE(number::text,'') AS number, " + auditColumns
	ContactColumns = "id, COALESCE(realname,'') AS realname, COALESCE(phone,'') AS phone, COALESCE(address,'') AS address, " + auditColumns
)
