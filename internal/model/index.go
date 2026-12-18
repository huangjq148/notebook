package model

type CreateInfo struct {
	CreateUser int     `db:"createuser" json:"createUser"`
	UpdateUser *int    `db:"updateuser" json:"updateUser"`
	CreateTime *string `db:"createtime" json:"createTime"`
	UpdateTime *string `db:"updatetime" json:"updateTime"`
}

type Order struct {
	Id        int     `db:"id" json:"id"`
	Name      string  `db:"name" json:"name"`
	Contact   string  `db:"contact" json:"contact"`
	Phone     *string `db:"phone" json:"phone"`
	Address   *string `db:"address" json:"address"`
	BuyPrice  string  `db:"buyprice" json:"buyPrice"`
	SellPrice string  `db:"sellprice" json:"sellPrice"`
	Number    string  `db:"number" json:"number"`
	OtherCost *string `db:"othercost" json:"otherCost"`
	Remark    *string `db:"remark" json:"remark"`
	Status    string  `db:"status" json:"status"`
	StockId   int     `db:"stockid" json:"stockId"`
	OrderTime string  `db:"ordertime" json:"orderTime"`
	*CreateInfo
}

type Contact struct {
	Id      string `db:"id" json:"id"`
	Name    string `db:"realname" json:"realname" form:"realname;required"`
	Phone   string `db:"phone" json:"phone" `
	Address string `db:"address" json:"address" form:"address"`
	*CreateInfo
}

type Product struct {
	// 对应 id 表字段
	Id int `db:"id" json:"id"`
	// 对应 name 表字段
	Name string `db:"name" json:"name"`
	// 进价
	BuyPrice string `db:"buyprice" json:"buyPrice"`
	// 售价
	SellPrice string `db:"sellprice" json:"sellPrice"`
	*CreateInfo
}

type Stock struct {
	// 对应 id 表字段
	Id int `db:"id" json:"id"`
	// 对应 name 表字段
	Name string `db:"name" json:"name"`
	// 进价
	BuyPrice string `db:"buyprice" json:"buyPrice"`
	// 售价
	SellPrice string `db:"sellprice" json:"sellPrice"`
	// 库存数量
	Number string `db:"number" json:"number"`
	*CreateInfo
}

type User struct {
	// 对应 id 表字段
	Id int `db:"id" json:"id"`
	// 对应 name 表字段
	Name string `db:"realname" json:"realname"`
	// 对应 sex 表字段
	Sex      *string `db:"sex" json:"sex"`
	Username string  `json:"username"`
	// 对应 avatar 表字段
	*CreateInfo
}

type Account struct {
	// 对应id表字段
	Id string `db:"id"`
	// 对应name表字段
	Username string `db:"username" json:"username" form:"username"`
	// 对应age表字段
	Password string `db:"password" json:"password"`
	// 对应rmb表字段
	UserId string `db:"userid" json:"userId"`
	*CreateInfo
}

type Alarm struct {
	// 对应id表字段
	Id int `db:"id" json:"id"`
	// 标题
	Title string `db:"title" json:"title" form:"title"`
	// 时间 - 日期
	Date string `db:"date" json:"date"`
	// 时间 - 小时
	Time string `db:"time" json:"time"`
	// 备注
	Description string `db:"description" json:"description"`
	// 是否重复
	IsRepeat string `db:"isrepeat" json:"isRepeat"`
	// 是否启用
	IsEnable string `db:"isenable" json:"isEnable"`
	*CreateInfo
}

type StudentWork struct {
	Id      int    `db:"id" json:"id"`
	Date    string `db:"date" json:"date"`
	Content string `db:"content" json:"content"`
	*CreateInfo
}

type Calculator struct {
	Id          int    `db:"id" json:"id"`
	Operations  string `db:"operations" json:"operations"`
	AnswerRange int    `db:"answerrange" json:"answerRange"`
	Count       int    `db:"count" json:"count"`
	Content     string `db:"content" json:"content"`
	*CreateInfo
}

// DataSyncConfig 数据同步邮件配置（全局单条记录，id=1）
type DataSyncConfig struct {
	Id int `db:"id" json:"id"`
	// 是否开启每日定时发送，"1" 开启 / "0" 关闭
	IsEnable string `db:"isenable" json:"isEnable"`
	// 发件邮箱完整地址
	MailUsername string `db:"mailusername" json:"mailUsername"`
	// QQ 邮箱 SMTP 授权码
	MailAuthCode string `db:"mailauthcode" json:"mailAuthCode"`
	MailFrom     string `db:"mailfrom" json:"mailFrom"`
	MailTo       string `db:"mailto" json:"mailTo"`
	MailHost     string `db:"mailhost" json:"mailHost"`
	MailPort     string `db:"mailport" json:"mailPort"`
	// 每天发送的小时（0-23）
	SendHour   int    `db:"sendhour" json:"sendHour"`
	UpdateTime string `db:"updatetime" json:"updateTime"`
}
