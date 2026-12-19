import { UserOutlined } from '@ant-design/icons';
import { Dropdown, type MenuProps } from 'antd';
import { useNavigate } from 'react-router-dom';
import { BackIcon, DesktopIcon, DraftIcon, ExportIcon } from './icons';
import styles from './AppBar.module.less';

type AppBarProps = {
  title: string;
  subtitle?: string;
  /** 大标题（首页）还是返回式小标题（内页） */
  variant?: 'home' | 'back';
  onBack?: () => void;
  /** 右侧追加内容（如选择模式的「取消」） */
  right?: React.ReactNode;
  /** 首页：草稿箱入口，count > 0 时显示角标 */
  draftCount?: number;
  onDraftClick?: () => void;
  /** 首页：导出图片 */
  onExport?: () => void;
  canExport?: boolean;
  /** 首页：切到电脑版 */
  onGoDesktop?: () => void;
  accountItems?: MenuProps['items'];
  /** 首页：列表滚动后收起副标题、标题降级，把高度还给内容 */
  compact?: boolean;
};

/**
 * 两个变体：
 * - home：22px 标题 + 日期副标题，右侧操作同一行同一基线
 * - back：返回 + 16px 标题，右侧可放文字入口
 *
 * home 的动作全部由本组件渲染，不再由调用方拼 `right`——
 * 各入口的尺寸、间距、按压反馈只有一处定义，才不会出现
 * 图标 21px、文字 12.5px、圆钮 44px 混排的参差。
 */
const AppBar = ({
  title,
  subtitle,
  variant = 'back',
  onBack,
  right,
  draftCount,
  onDraftClick,
  onExport,
  canExport = true,
  onGoDesktop,
  accountItems,
  compact = false,
}: AppBarProps) => {
  const navigate = useNavigate();

  if (variant === 'home') {
    return (
      <header className={compact ? `${styles.home} ${styles.homeCompact}` : styles.home}>
        <div className={styles.homeText}>
          <h1 className={styles.homeTitle}>{title}</h1>
          {subtitle ? <div className={styles.homeSubtitle}>{subtitle}</div> : null}
        </div>

        <div className={styles.actions}>
          {onDraftClick ? (
            <button type="button" className={styles.iconButton} aria-label="草稿箱" onClick={onDraftClick}>
              <DraftIcon />
              {draftCount ? <i className={styles.badge}>{draftCount > 9 ? '9+' : draftCount}</i> : null}
            </button>
          ) : null}

          {onExport ? (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="导出图片"
              disabled={!canExport}
              onClick={onExport}
            >
              <ExportIcon />
            </button>
          ) : null}

          {onGoDesktop ? (
            <button type="button" className={styles.desktop} aria-label="切换到电脑版" onClick={onGoDesktop}>
              <DesktopIcon />
              <span>电脑版</span>
            </button>
          ) : null}

          {accountItems?.length ? (
            <Dropdown menu={{ items: accountItems }} trigger={['click']} placement="bottomRight">
              <button type="button" className={styles.iconButton} aria-label="账号菜单" aria-haspopup="menu">
                <UserOutlined style={{ fontSize: 20 }} />
              </button>
            </Dropdown>
          ) : null}

          {right}
        </div>
      </header>
    );
  }

  return (
    <header className={styles.bar}>
      <button
        type="button"
        className={styles.back}
        aria-label="返回"
        onClick={() => {
          if (onBack) {
            onBack();
            return;
          }
          navigate(-1);
        }}
      >
        <BackIcon />
      </button>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.right}>{right}</div>
    </header>
  );
};

export default AppBar;
