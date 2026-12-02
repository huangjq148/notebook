import { useUser } from '@/store';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AppBar from './components/AppBar';
import { Sheet } from './components/Overlay';
import { summarize } from './money';
import { readDrafts, removeDraft } from './storage';
import type { DraftRecord } from './types';
import styles from './Drafts.module.less';

const dayLabel = (updatedAt: number) => {
  const time = dayjs(updatedAt);
  const today = dayjs().startOf('day');
  const diff = time.startOf('day').diff(today, 'day');
  const dayText = diff === 0 ? '今天' : diff === -1 ? '昨天' : time.format('M 月 D 日');
  return `${dayText} ${time.format('HH:mm')}`;
};

const Drafts = () => {
  const navigate = useNavigate();
  const userInfo = useUser((store) => store.userInfo);
  const getUserInfo = useUser((store) => store.getUserInfo);
  const userId = userInfo.id || '';

  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [removeTarget, setRemoveTarget] = useState<DraftRecord | null>(null);

  useEffect(() => {
    if (!userInfo.id) {
      getUserInfo().catch(() => undefined);
    }
  }, [userInfo.id, getUserInfo]);

  useEffect(() => {
    if (!userId) return;
    setDrafts(readDrafts(userId));
  }, [userId]);

  return (
    <div className={styles.page}>
      <AppBar title="草稿箱" />

      <div className={styles.scroll}>
        <p className={styles.note}>草稿只存在这台手机上，换设备看不到。提交成功后会自动清掉。</p>

        {drafts.length ? (
          drafts.map((draft) => {
            const summary = summarize(draft.rows);
            const customer = draft.contact.trim();
            return (
              <article className={styles.card} key={draft.id}>
                <div className={styles.top}>
                  <b>{dayLabel(draft.updatedAt)}</b>
                  <span className={styles.amount}>¥{summary.amount}</span>
                </div>
                <div className={styles.sub}>
                  {customer || '未填姓名'} · {summary.count} 条
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.continueButton}
                    onClick={() => navigate('/mobile/orders/new', { state: { draftId: draft.id } })}
                  >
                    继续录入
                  </button>
                  <button type="button" className={styles.deleteButton} onClick={() => setRemoveTarget(draft)}>
                    删除
                  </button>
                </div>
              </article>
            );
          })
        ) : (
          <div className={styles.empty}>
            <h4>没有草稿</h4>
            <p>录入过程中会自动保存，中断后回来还能接着填。</p>
            <button
              type="button"
              className={styles.emptyButton}
              onClick={() => navigate('/mobile/orders/new', { state: { fresh: true } })}
            >
              ＋ 去录入订单
            </button>
          </div>
        )}
      </div>

      <Sheet
        open={!!removeTarget}
        title="删除这份草稿？"
        description={removeTarget ? `${dayLabel(removeTarget.updatedAt)} · ${summarize(removeTarget.rows).count} 条订单` : ''}
        confirmText="删除"
        cancelText="取消"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            removeDraft(userId, removeTarget.id);
            setDrafts(readDrafts(userId));
          }
          setRemoveTarget(null);
        }}
      />
    </div>
  );
};

export default Drafts;
