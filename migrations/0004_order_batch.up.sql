CREATE TABLE IF NOT EXISTS t_order_batch (
  createuser int NOT NULL,
  requestid varchar(64) COLLATE "C" NOT NULL,
  payloadhash char(64) NOT NULL,
  orderids text NOT NULL,
  createtime varchar(20) NOT NULL,
  PRIMARY KEY (createuser, requestid)
);
