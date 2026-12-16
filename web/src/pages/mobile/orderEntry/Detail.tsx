import { deleteOrder, queryOrderById, revokeStockOrder } from '@/services/order';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import AppBar from './components/AppBar';
import ImagePreview from './components/ImagePreview';
import { Sheet, Toast, useToast } from './components/Overlay';
import { formatAmount, formatSigned, orderAmount, orderProfit, toDecimal } from './money';
import type { MobileOrder } from './types';
import { useImageExport } from './useImageExport';
import styles from './Detail.module.less';

const dayText = (dateText?: string) => {
  if (!dateText) return '—';
  const day = dayjs(dateText.slice(0, 10));
  if (!day.isValid()) return dateText;
  const diff = day.startOf('day').diff(dayjs().startOf('day'), 'day');
  const suffix = diff === 0 ? '今天' : diff === -1 ? '昨天' : diff === 1 ? '明天' : '';
  return `${day.format('M 月 D 日')}${suffix ? ` · ${suffix}` : ''}`;
};

const timeText = (value?: string | null) => {
  if (!value) return '—';
  return value.length >= 16 ? value.slice(11, 16) : value;
};

const Detail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const numericId = Number(id);

  const [order, setOrder] = useState<MobileOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const stockOrder = (order?.stockId ?? 0) > 0;
  const { text: toastText, show: showToast } = useToast();
  const { preview, busy: exporting, saving, open: openPreview, close: closePreview, save: saveImage } =
    useImageExport(showToast);

  useEffect(() => {
    let alive = true;
    if (!numericId) {
      setFailed(true);
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    setLoading(true);
    queryOrderById(numericId)
      .then((data) => {
        if (alive) setOrder(data as MobileOrder);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [numericId]);

  const handleDelete = async () => {
    if (!order?.id) return;
    setDeleting(true);
    try {
      await (stockOrder ? revokeStockOrder(order.id) : deleteOrder(order.id));
      navigate('/mobile/orders', { replace: true });
    } catch {
      showToast(stockOrder ? '撤销出库失败，请重试' : '删除失败，请重试');
      setDeleting(false);
    }
  };

  const handleCopy = () => {
    if (!order) return;
    navigate('/mobile/orders/new', {
      state: {
        prefill: {
          date: dayjs().format('YYYY-MM-DD'),
          contact: order.contact,
          rows: [
            {
              name: order.name,
              buyPrice: order.buyPrice,
              sellPrice: order.sellPrice,
              number: order.number,
              otherCost: order.otherCost ?? '0',
            },
          ],
        },
      },
    });
  };

  const profit = order ? orderProfit(order) : toDecimal(0);

  return (
    <div className={styles.page}>
      <AppBar
        title="订单详情"
        right={
          order ? (
            <button
              type="button"
              className={styles.textButton}
              disabled={exporting}
              onClick={() => openPreview([order])}
            >
              {exporting ? '生成中…' : '导出图片'}
            </button>
          ) : undefined
        }
      />

      <div className={styles.scroll}>
        {loading ? (
          <div className={styles.state}>加载中…</div>
        ) : failed || !order ? (
          <div className={styles.state}>
            <h4>找不到这条订单</h4>
            <p>它可能已被删除，或者网络不通。</p>
            <button type="button" className={styles.stateButton} onClick={() => navigate('/mobile/orders')}>
              回订单列表
            </button>
          </div>
        ) : (
          <>
            <div className={styles.amount}>
              ¥{formatAmount(orderAmount(order))}
              <em className={profit.isNegative() ? styles.negative : ''}>本单毛利 {formatSigned(profit)}</em>
            </div>

            <div className={styles.card}>
              <div className={styles.row}>
                <span>姓名</span>
                <b>{order.contact || '—'}</b>
              </div>
              <div className={styles.row}>
                <span>产品</span>
                <b>{order.name || '—'}</b>
              </div>
              <div className={styles.row}>
                <span>进价 / 售价</span>
                <b className={styles.mono}>
                  {formatAmount(order.buyPrice)} / {formatAmount(order.sellPrice)}
                </b>
              </div>
              <div className={styles.row}>
                <span>数量</span>
                <b>{order.number} 件</b>
              </div>
              <div className={styles.row}>
                <span>其他费用</span>
                <b className={styles.mono}>{formatAmount(order.otherCost)}</b>
              </div>
              <div className={styles.row}>
                <span>日期</span>
                <b>{dayText(order.orderTime)}</b>
              </div>
              <div className={styles.row}>
                <span>录入时间</span>
                <b className={styles.mono}>{timeText(order.createTime)}</b>
              </div>
            </div>
          </>
        )}
      </div>

      {order ? (
        <div className={styles.dock}>
          <button type="button" className={styles.ghostDanger} onClick={() => setConfirmOpen(true)}>
            {stockOrder ? '撤销出库' : '删除'}
          </button>
          <button type="button" className={styles.primary} onClick={handleCopy}>
            复制为新记录
          </button>
        </div>
      ) : null}

      <Toast text={toastText} />

      <Sheet
        open={confirmOpen}
        title={stockOrder ? '撤销这笔出库？' : '删除这条订单？'}
        description={stockOrder ? '撤销后将恢复对应库存，并删除这条订单。' : '这条订单将被删除，且不可恢复。'}
        confirmText={stockOrder ? '撤销出库' : '删除'}
        cancelText="取消"
        danger
        loading={deleting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleDelete}
      />

      <ImagePreview
        open={!!preview}
        url={preview?.url ?? ''}
        count={preview?.count ?? 0}
        saving={saving}
        onClose={closePreview}
        onSave={saveImage}
      />
    </div>
  );
};

export default Detail;
