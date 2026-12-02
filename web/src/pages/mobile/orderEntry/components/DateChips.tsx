import { ConfigProvider, DatePicker } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { CalendarIcon } from './icons';
import styles from './DateChips.module.less';

type DateChipsProps = {
  value: string;
  onChange: (date: string) => void;
};

const FORMAT = 'YYYY-MM-DD';

/**
 * 面板格子收小一点：默认 cellWidth 40 时整块面板 330px 宽，
 * 320px 的老机型（iPhone SE 一代、部分安卓）会被挤出屏幕。
 * 34px 的格子仍然够点，面板宽度落在 300px 以内。
 */
const PANEL_THEME = { components: { DatePicker: { cellWidth: 34, cellHeight: 30 } } };

/**
 * 日期切换器（PRD 6.2.2 / 设计 4.2）：
 * chip 里并列「今天 12-01」两个信息——只写「今天」用户补录昨天的单时看不到日期数字，
 * 第二天回看也无法确认录到哪天了。补录（非今天）时高亮，避免日期被忽略。
 *
 * 右侧换成 antd DatePicker：面板自带年/月切换与「今天」，也不像原生 date input
 * 那样弹层长得由各家 WebView 自己决定（iOS/安卓/微信里样式与可回退的粒度都不一样）。
 * 手机上必须 `inputReadOnly`：否则点开先弹软键盘，面板被顶出视口；
 * 选日期由面板直接给出，不需要手动输入。
 */
const DateChips = ({ value, onChange }: DateChipsProps) => {
  const today = dayjs();
  const isToday = value === today.format(FORMAT);

  const quick = [
    { key: 'today', label: '今天', date: today },
    { key: 'yesterday', label: '昨天', date: today.subtract(1, 'day') },
    { key: 'before', label: '前天', date: today.subtract(2, 'day') },
  ];

  const handlePick = (next: Dayjs | null) => {
    if (!next || !next.isValid()) return;
    onChange(next.format(FORMAT));
  };

  return (
    <div className={styles.datebar}>
      <span className={`${styles.label} ${isToday ? '' : styles.labelWarn}`}>
        日期{isToday ? '' : ' · 补录'}
      </span>
      <div className={styles.chips}>
        {quick.map((item) => {
          const dateText = item.date.format(FORMAT);
          const active = value === dateText;
          return (
            <button
              key={item.key}
              type="button"
              className={`${styles.chip} ${active ? styles.chipOn : ''}`}
              onClick={() => onChange(dateText)}
            >
              {item.label}
              {item.key === 'today' || active ? <em>{item.date.format('MM-DD')}</em> : null}
            </button>
          );
        })}
      </div>
      {/* 自定义日期只在这里显示（chip 只覆盖今天/昨天/前天），所以按钮要带出日期本身 */}
      <ConfigProvider theme={PANEL_THEME}>
        <DatePicker
          value={value ? dayjs(value) : null}
          onChange={handlePick}
          format="MM-DD"
          allowClear={false}
          inputReadOnly
          size="small"
          variant="borderless"
          placement="bottomRight"
          className={`${styles.picker} ${isToday ? '' : styles.pickerOn}`}
          suffixIcon={<CalendarIcon size={16} />}
          placeholder="选日期"
          aria-label="订单日期"
        />
      </ConfigProvider>
    </div>
  );
};

export default DateChips;
