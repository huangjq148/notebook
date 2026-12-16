import { DeleteConfirmButton, DateRangePicker, OrderContactInput, OrderProductInput, SearchForm, TextButton, Table } from '@/components';
import { useTable } from '@/hooks';
import { deleteOrder, queryOrder, revokeStockOrder } from '@/services/order';
import { Button, Form, message, Modal, Space } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import BatchCreate from './BatchCreate';
import EditPage from './Edit';
import { copy } from '@/utils';
import dayjs from 'dayjs';
import styles from './index.module.less';
import { Order } from '@/global';
import { drawTableImage } from '@/utils/tableImage';
import { buildOrderCopyText, buildOrderSheet } from '@/utils/orderSheet';
import { formatAmount, orderProfit, orderTotal, toDecimal } from '@/utils/orderMoney';
import useOrderStatistics from '@/hooks/useOrderStatistics';

export default () => {
  const [form] = Form.useForm();
  const tableCardRef = useRef<HTMLDivElement>(null);
  const [tableScrollHeight, setTableScrollHeight] = useState(1);

  useLayoutEffect(() => {
    const card = tableCardRef.current;
    if (!card) return;
    const table = card.querySelector<HTMLElement>('.ant-table');
    const body = card.querySelector<HTMLElement>('.ant-table-body');
    const pagination = card.querySelector<HTMLElement>('.ant-pagination');
    if (!table || !body) return;

    const updateHeight = () => {
      const cardStyle = getComputedStyle(card);
      const paginationStyle = pagination ? getComputedStyle(pagination) : null;
      const paginationHeight = pagination
        ? pagination.getBoundingClientRect().height +
          parseFloat(paginationStyle!.marginTop) +
          parseFloat(paginationStyle!.marginBottom)
        : 0;
      const tableChromeHeight = table.getBoundingClientRect().height - body.getBoundingClientRect().height;
      const availableHeight =
        card.clientHeight -
        parseFloat(cardStyle.paddingTop) -
        parseFloat(cardStyle.paddingBottom) -
        paginationHeight -
        tableChromeHeight;
      setTableScrollHeight(Math.max(1, Math.floor(availableHeight)));
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(card);
    observer.observe(table);
    if (pagination) observer.observe(pagination);
    return () => observer.disconnect();
  });
  const [conditions, setConditions] = useState<Record<string, any>>({});
  const { dataSource, loading, failed: listFailed, filteredTotal, pagination, handlePageChange } = useTable<Order>({
    request: queryOrder,
    conditions,
    defaultPageSize: 15,
  });
  const [modalOptions, setModalOptions] = useState({
    id: 0,
    open: false,
  });
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [generatedImageUrl, setGeneratedImageUrl] = useState('');
  const generatedImageUrlRef = useRef('');
  const [selectedRows, setSelectedRows] = useState<Order[]>([]);
  const { summary, loading: summaryLoading, failed: summaryFailed, refresh: refreshSummary } =
    useOrderStatistics(conditions, filteredTotal);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => {
    clearTimeout(searchTimer.current);
    if (generatedImageUrlRef.current) URL.revokeObjectURL(generatedImageUrlRef.current);
  }, []);

  const refreshOrders = () => {
    // Mutation callbacks can finish after a filter change. Refresh the current filter and page.
    setSelectedRows([]);
    handlePageChange((current) => ({ ...current, current: 1 }));
    setConditions((current) => ({ ...current }));
  };

  const handleOrderDelete = async (id = 0) => {
    await deleteOrder(id);
    message.success('删除成功');
    refreshOrders();
  };

  const handleCopyClick = () => {
    if (!selectedRows.length) {
      message.warning('未选择要复制的数据');
      return;
    }
    if (copy(buildOrderCopyText(selectedRows))) {
      message.success('复制成功');
    } else {
      message.error('复制失败，请重试');
    }
  };

  const handleContactClick = (contact: string) => {
    const isCurrentFilter = conditions.contact === contact;
    form.setFieldsValue({ contact: isCurrentFilter ? undefined : contact });
    handleFormSearch(form.getFieldsValue());
  };

  const handleProductClick = (name: string) => {
    const isCurrentFilter = conditions.name === name;
    form.setFieldsValue({ name: isCurrentFilter ? undefined : name });
    handleFormSearch(form.getFieldsValue());
  };

  const handleDateClick = (date: string) => {
    const isCurrentFilter = conditions.startCreateDate === date && conditions.endCreateDate === date;
    form.setFieldsValue({ createTime: isCurrentFilter ? undefined : [dayjs(date), dayjs(date)] });
    handleFormSearch(form.getFieldsValue());
  };

  const handleQuickDate = (offsetDays: number) => {
    const date = dayjs().add(offsetDays, 'day');
    form.setFieldsValue({ createTime: [date, date] });
    handleFormSearch(form.getFieldsValue());
  };

  const handleFormSearch = (values: any) => {
    clearTimeout(searchTimer.current);
    const { createTime, ...restValues } = values;
    let newConditions = restValues;

    if (createTime) {
      newConditions = {
        ...restValues,
        startCreateDate: dayjs(createTime[0]).format('YYYY-MM-DD'),
        endCreateDate: dayjs(createTime[1]).format('YYYY-MM-DD'),
      };
    }

    setSelectedRows([]);
    handlePageChange((current) => ({ ...current, current: 1 }));
    setConditions(newConditions);
  };

  // 查询条件变化时自动发起查询（防抖 300ms）
  const handleFormValuesChange = (_: any, allValues: any) => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }
    searchTimer.current = setTimeout(() => {
      handleFormSearch(allValues);
    }, 300);
  };

  const handleAfterEdit = () => {
    refreshOrders();
    // 延迟关闭弹框，让表单有时间重置
    setTimeout(() => {
      setModalOptions({
        id: 0,
        open: false,
      });
    }, 100);
  };

  const handleAfterBatchCreate = () => {
    setBatchModalOpen(false);
    refreshOrders();
  };

  const handleEditClick = (id?: number) => {
    if (!id) return;
    setModalOptions({
      id,
      open: true,
    });
  };

  const handleRevokeOutStock = (order: Order) => {
    Modal.confirm({
      title: '撤销出库',
      content: `确认撤销“${order.name}”的库存出库？`,
      okText: '撤销',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await revokeStockOrder(order.id ?? 0);
        refreshOrders();
        message.success('撤销库存订单成功');
      },
    });
  };

  const columns = [
    {
      title: '产品名',
      dataIndex: 'name',
      fixed: 'left',
      render: (text: string) => <TextButton onClick={() => handleProductClick(text)}>{text}</TextButton>,
    },
    {
      title: '姓名',
      dataIndex: 'contact',
      render: (text: string, record: Order) => (
        <TextButton onClick={() => handleContactClick(record.contact)}>{text}</TextButton>
      ),
    },
    {
      title: '进价',
      dataIndex: 'buyPrice',
    },
    {
      title: '售价',
      dataIndex: 'sellPrice',
    },
    {
      title: '数量',
      dataIndex: 'number',
    },
    {
      title: '其他费用',
      dataIndex: 'otherCost',
      render: (text: number) => text || '-',
    },
    {
      title: '利润',
      key: 'profit',
      render: (_: unknown, record: Order) => formatAmount(orderProfit(record)),
    },
    // {
    //     title: '备注',
    //     dataIndex: 'remark',
    //     render: (text: string) => text || "-"
    // },
    {
      title: '日期',
      dataIndex: 'orderTime',
      width: 140,
      render: (text: string, record: Order) => {
        const date = dayjs(text || record.createTime).format('YYYY-MM-DD');
        return <TextButton onClick={() => handleDateClick(date)}>{date}</TextButton>;
      },
    },
    // {
    //   title: "状态",
    //   dataIndex: "status",
    //   width: 80,
    //   render(status: string) {
    //     return (
    //       <span className={styles.status} data-status={status}>
    //         {translateToArray("STATUS")[status]}
    //       </span>
    //     );
    //   },
    // },
    {
      title: '操作',
      key: 'operation',
      width: 180,
      render: (_: any, record: Order) => (
        <Space size="middle">
          <TextButton onClick={() => handleEditClick(record.id)}>编辑</TextButton>
          {record.stockId ? (
            <TextButton
              onClick={() => {
                handleRevokeOutStock(record);
              }}
              danger
            >
              撤销出库
            </TextButton>
          ) : (
            <DeleteConfirmButton onConfirm={() => handleOrderDelete(record.id)}>
              <TextButton danger>删除</TextButton>
            </DeleteConfirmButton>
          )}
        </Space>
      ),
    },
  ];

  const handleGenerateImage = () => {
    if (!selectedRows.length) {
      message.warning('请先选择要导出的数据');
      return;
    }

    const canvas = drawTableImage(buildOrderSheet(selectedRows));
    if (!canvas) {
      message.error('生成图片失败');
      return;
    }

    canvas.toBlob((blob) => {
      if (!blob) {
        message.error('生成图片失败');
        return;
      }
      // 释放上一次生成的图片资源
      if (generatedImageUrlRef.current) {
        URL.revokeObjectURL(generatedImageUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      generatedImageUrlRef.current = url;
      setGeneratedImageUrl(url);
      setImageModalOpen(true);
    }, 'image/png');
  };

  const handleCloseImageModal = () => {
    setImageModalOpen(false);
    if (generatedImageUrlRef.current) {
      URL.revokeObjectURL(generatedImageUrlRef.current);
      generatedImageUrlRef.current = '';
    }
    setGeneratedImageUrl('');
  };

  const handleDownloadImage = () => {
    if (!generatedImageUrl) return;
    const link = document.createElement('a');
    link.href = generatedImageUrl;
    link.download = `订单_${dayjs().format('YYYYMMDD_HHmmss')}.png`;
    link.click();
  };

  return (
    <div className={styles.orderPage}>
      <SearchForm>
        <Form form={form} onFinish={handleFormSearch} onValuesChange={handleFormValuesChange} layout="inline">
          <Form.Item label="品名" name="name" className={styles.searchInput}>
            <OrderProductInput placeholder="商品名称" />
          </Form.Item>
          <Form.Item label="姓名" name="contact" className={styles.searchInput}>
            <OrderContactInput placeholder="客户姓名" />
          </Form.Item>
          <Form.Item label="日期">
            <Space.Compact>
              <Button onClick={() => handleQuickDate(-1)}>昨天</Button>
              <Button onClick={() => handleQuickDate(0)}>今天</Button>
              <Form.Item name="createTime" noStyle>
                <DateRangePicker />
              </Form.Item>
            </Space.Compact>
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" onClick={() => setBatchModalOpen(true)}>
                批量新增
              </Button>
              <Button disabled={!selectedRows.length || loading || listFailed} onClick={handleCopyClick}>
                复制
              </Button>
              <Button disabled={!selectedRows.length || loading || listFailed} onClick={handleGenerateImage}>
                生成图片
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </SearchForm>
      <SearchForm>
        <Space size={[16, 8]} wrap>
          <strong>汇总</strong>
          {summaryLoading && !listFailed && <span role="status">加载中…</span>}
          {summaryFailed && (
            <span role="status">
              汇总加载失败 <TextButton onClick={refreshSummary}>重试</TextButton>
            </span>
          )}
          {summary && (
            <>
              <span className={styles.summaryMetric}>
                销售额 <strong className={styles.summarySales}>¥{formatAmount(summary.sellMoney)}</strong>
              </span>
              <span className={styles.summaryMetric}>
                费用 <strong className={styles.summaryFees}>¥{formatAmount(summary.otherCost)}</strong>
              </span>
              <span className={styles.summaryMetric}>
                含费用合计 <strong className={styles.summarySettlement}>¥{formatAmount(summary.settlementMoney)}</strong>
              </span>
              <span className={styles.summaryMetric}>
                成本 <strong className={styles.summaryCost}>¥{formatAmount(summary.buyMoney)}</strong>
              </span>
              <span className={styles.summaryMetric}>
                利润{' '}
                <strong className={toDecimal(summary.profit).lt(0) ? styles.summaryLoss : styles.summaryProfit}>
                  ¥{formatAmount(summary.profit)}
                </strong>
              </span>
            </>
          )}
          {listFailed && (
            <span role="status">
              明细加载失败 <TextButton onClick={refreshOrders}>重试</TextButton>
            </span>
          )}
          {!listFailed && selectedRows.length > 0 && (
            <span className={styles.summaryMetric}>
              已选 {selectedRows.length} 条 <strong className={styles.summarySettlement}>¥{formatAmount(orderTotal(selectedRows))}</strong>
            </span>
          )}
        </Space>
      </SearchForm>

      <div ref={tableCardRef} className={`${styles.tableWrapper} ${styles.orderTable}`}>
        <Table<Order>
          scroll={{ x: 'max-content', y: tableScrollHeight }}
          rowSelection={{
            type: 'checkbox' as const,
            selectedRowKeys: selectedRows.map((row) => row.id!),
            getCheckboxProps: () => ({ disabled: loading || listFailed }),
            onChange: (_: React.Key[], rows: Order[]) => {
              if (!loading && !listFailed) setSelectedRows(rows);
            },
          }}
          rowKey="id"
          loading={loading}
          pagination={pagination}
          onChange={(nextPagination) => {
            setSelectedRows([]);
            handlePageChange(nextPagination);
          }}
          dataSource={listFailed ? [] : dataSource}
          columns={columns}
        />
      </div>

      <Modal
        destroyOnClose
        footer={null}
        title="编辑"
        open={modalOptions.open}
        onCancel={() =>
          setModalOptions({
            id: 0,
            open: false,
          })
        }
      >
        {modalOptions.id ? <EditPage onSubmit={handleAfterEdit} id={modalOptions.id} /> : null}
      </Modal>

      <Modal
        destroyOnClose
        footer={null}
        title={'批量新增'}
        open={batchModalOpen}
        width={1000}
        onCancel={() => {
          if (!batchSubmitting) setBatchModalOpen(false);
        }}
        closable={!batchSubmitting}
        keyboard={!batchSubmitting}
        maskClosable={!batchSubmitting}
        styles={{ body: { maxHeight: '75vh', overflowY: 'auto' } }}
      >
        <BatchCreate onSubmit={handleAfterBatchCreate} onSubmittingChange={setBatchSubmitting} />
      </Modal>

      <Modal
        title="生成图片"
        open={imageModalOpen}
        width={800}
        onCancel={handleCloseImageModal}
        footer={[
          <Button key="download" type="primary" onClick={handleDownloadImage}>
            下载图片
          </Button>,
        ]}
      >
        <div style={{ maxHeight: 560, overflow: 'auto', textAlign: 'center' }}>
          <img src={generatedImageUrl} alt="生成的订单图片" style={{ maxWidth: '100%' }} />
        </div>
      </Modal>

    </div>
  );
};
