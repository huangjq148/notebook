import { createOrderBatch } from '@/services/order';
import { useUser } from '@/store';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AppBar from './components/AppBar';
import BottomDock from './components/BottomDock';
import DateChips from './components/DateChips';
import NameSuggest from './components/NameSuggest';
import OrderCard from './components/OrderCard';
import type { CardPrompt, RowField } from './components/OrderCard';
import { Sheet, Toast, useToast } from './components/Overlay';
import { PlusIcon } from './components/icons';
import { isAmountValid, summarize } from './money';
import { findSimilarName, formatMonthDay, formatRelativeDay, suggestNames } from './nameMatch';
import { buildBatchOrders, createRow, generateRequestId, isBlankBatch } from './rows';
import {
  appendOutbox,
  bumpIgnoreCount,
  clearActiveDraftId,
  readActiveDraftId,
  readDraft,
  readIgnoreCounts,
  removeDraft,
  saveActiveDraftId,
  saveDraft,
  todayKey,
} from './storage';
import type { NameOption, Row } from './types';
import { useReference } from './useReference';
import styles from './index.module.less';

const FIELD_ORDER: RowField[] = ['name', 'buyPrice', 'sellPrice', 'number', 'otherCost'];
const EMPTY_OPTIONS: NameOption[] = [];

/** 客户姓名不在任何一张卡片里，用这个 key 复用同一套联想/提示状态 */
const CONTACT_KEY = '__contact__';
type SuggestField = 'contact' | RowField;

type EntryState = {
  contact: string;
  date: string;
  rows: Row[];
  errors: Record<string, string>;
};

type EntryAction =
  | { type: 'reset'; contact: string; date: string; rows: Row[] }
  | { type: 'setContact'; contact: string }
  | { type: 'setDate'; date: string }
  | { type: 'patch'; key: string; patch: Partial<Row> }
  | { type: 'insert'; row: Row }
  | { type: 'remove'; key: string }
  | { type: 'errors'; errors: Record<string, string> };

const reducer = (state: EntryState, action: EntryAction): EntryState => {
  switch (action.type) {
    case 'reset':
      return { contact: action.contact, date: action.date, rows: action.rows, errors: {} };
    case 'setContact':
      return { ...state, contact: action.contact };
    case 'setDate':
      return { ...state, date: action.date };
    case 'patch': {
      const rows = state.rows.map((row) => (row.key === action.key ? { ...row, ...action.patch } : row));
      const errors = { ...state.errors };
      delete errors[action.key];
      return { ...state, rows, errors };
    }
    case 'insert':
      return { ...state, rows: [...state.rows, action.row] };
    case 'remove':
      return { ...state, rows: state.rows.filter((row) => row.key !== action.key) };
    case 'errors':
      return { ...state, errors: action.errors };
    default:
      return state;
  }
};

const initialState = (): EntryState => ({
  contact: '',
  date: dayjs().format('YYYY-MM-DD'),
  rows: [createRow()],
  errors: {},
});

/** 一次录入只对应一个客户：姓名先校验，错误单独挂在顶部输入框上 */
const validateContact = (contact: string): string | undefined => {
  const value = contact.trim();
  if (!value) return '请填写客户姓名';
  if (value.length > 100) return '姓名过长（最多 100 字）';
  return undefined;
};

/** 明细校验口径与后端 validateBatch 逐条对齐（PRD 第 7 节） */
const validateRows = (rows: Row[]): Record<string, string> => {
  const errors: Record<string, string> = {};
  rows.forEach((row, index) => {
    const prefix = `第 ${index + 1} 条：`;
    const name = row.name.trim();

    if (!name) {
      errors[row.key] = `${prefix}请填写产品名`;
    } else if (name.length > 100) {
      errors[row.key] = '产品名过长（最多 100 字）';
    } else if (
      !isAmountValid(row.buyPrice) ||
      !isAmountValid(row.sellPrice) ||
      (row.otherCost !== '' && !isAmountValid(row.otherCost))
    ) {
      errors[row.key] = `${prefix}只能填非负数字，最多 4 位小数`;
    } else if (!(Number(row.number) > 0)) {
      errors[row.key] = `${prefix}数量必须大于 0`;
    }
  });
  return errors;
};

const EntryPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const userInfo = useUser((store) => store.userInfo);
  const getUserInfo = useUser((store) => store.getUserInfo);
  const userId = userInfo.id || '';

  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [submitting, setSubmitting] = useState(false);
  const [suggest, setSuggest] = useState<{ rowKey: string; field: SuggestField; keyword: string } | null>(null);
  const [prompts, setPrompts] = useState<Record<string, { target: string; field: SuggestField; value: string }>>({});
  const [contactError, setContactError] = useState<string | null>(null);
  const [shakeContact, setShakeContact] = useState(false);
  const [shakeKey, setShakeKey] = useState<string | null>(null);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const [storageWarn, setStorageWarn] = useState(false);
  const [newNames, setNewNames] = useState<string[] | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const { text: toastText, show: showToast } = useToast();
  const reference = useReference();

  // 回调里要读最新的行与联想状态，但入参必须保持稳定，否则每次按键都会让
  // 20 张卡片一起重渲染（设计第 8 节的性能要求）。
  const rowsRef = useRef(state.rows);
  rowsRef.current = state.rows;
  const suggestRef = useRef(suggest);
  suggestRef.current = suggest;

  const draftIdRef = useRef('');
  const requestIdRef = useRef('');
  // 客户名联想浮层的锚点（浮层 portal 到 body，靠这个输入框定位）
  const contactRef = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<{ key: string; field: RowField } | null>(null);
  const ignoreCountsRef = useRef<Record<string, number>>({});
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!userInfo.id) {
      getUserInfo().catch(() => undefined);
    }
  }, [userInfo.id, getUserInfo]);

  // ------------------------------------------------------------ 初始化 / 草稿
  useEffect(() => {
    if (!userId || initializedRef.current) return;
    initializedRef.current = true;
    ignoreCountsRef.current = readIgnoreCounts(todayKey());

    const navState = (location.state || {}) as {
      draftId?: string;
      prefill?: { date?: string; contact?: string; rows?: Partial<Row>[] };
      /** 首页「录入订单」：一次录入 = 一个新客户，不继承任何草稿 */
      fresh?: boolean;
    };

    // 点「录入订单」进来：表单必须是空的。
    // 之前这里会恢复最近一份草稿，于是下一单总是带着上一个人的姓名和明细。
    if (navState.fresh) {
      const id = `d${Date.now().toString(36)}`;
      draftIdRef.current = id;
      saveActiveDraftId(userId, id);
      // 立刻把标记抹掉：刷新时走下面的「本标签页草稿」分支接着填，
      // 否则每刷一次就再开一张空白单，正在填的内容全丢。
      navigate(location.pathname, { replace: true, state: null });
      return;
    }

    // 从草稿箱「继续录入」进来：直接载入指定草稿
    if (navState.draftId) {
      const draft = readDraft(userId, navState.draftId);
      if (draft) {
        draftIdRef.current = draft.id;
        saveActiveDraftId(userId, draft.id);
        dispatch({
          type: 'reset',
          contact: draft.contact,
          date: draft.date,
          rows: draft.rows.length ? draft.rows : [createRow()],
        });
        return;
      }
    }

    // 从详情页「复制为新记录」进来：预填客户与一行明细
    if (navState.prefill?.rows?.length) {
      const id = `d${Date.now().toString(36)}`;
      draftIdRef.current = id;
      saveActiveDraftId(userId, id);
      dispatch({
        type: 'reset',
        contact: navState.prefill.contact || '',
        date: navState.prefill.date || dayjs().format('YYYY-MM-DD'),
        rows: navState.prefill.rows.map((row) => createRow(row)),
      });
      return;
    }

    // 直接打开这条地址（刷新 / 从别的页面回来）：只接续「本标签页正在填的那一单」。
    // 不再无条件挑最近一份草稿——那样等于把上一个人的数据塞进新录入。
    const active = readActiveDraftId(userId);
    const current = active ? readDraft(userId, active) : undefined;
    if (current) {
      draftIdRef.current = current.id;
      dispatch({
        type: 'reset',
        contact: current.contact,
        date: current.date,
        rows: current.rows.length ? current.rows : [createRow()],
      });
      setRestoredAt(current.updatedAt);
      return;
    }

    const id = `d${Date.now().toString(36)}`;
    draftIdRef.current = id;
    saveActiveDraftId(userId, id);
  }, [userId, location.state]);

  // ------------------------------------------------------------ 自动草稿（300ms 防抖）
  const latestRef = useRef(state);
  latestRef.current = state;
  /** 提交成功 / 已入待同步队列后不要再把草稿写回去 */
  const skipSaveRef = useRef(false);

  useEffect(() => {
    if (!userId || !initializedRef.current) return undefined;
    if (!draftIdRef.current) return undefined;
    if (skipSaveRef.current) return undefined;
    if (isBlankBatch(state.rows, state.contact)) return undefined;

    const timer = window.setTimeout(() => {
      const ok = saveDraft(userId, {
        id: draftIdRef.current,
        contact: state.contact,
        date: state.date,
        rows: state.rows,
        updatedAt: Date.now(),
      });
      setStorageWarn(!ok);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [state.contact, state.rows, state.date, userId]);

  // 输完最后一格立刻切走（比如点「草稿箱」）时，防抖还没落盘，这里补一次同步保存
  useEffect(
    () => () => {
      const snapshot = latestRef.current;
      if (!userId || !draftIdRef.current || skipSaveRef.current) return;
      if (isBlankBatch(snapshot.rows, snapshot.contact)) return;
      saveDraft(userId, {
        id: draftIdRef.current,
        contact: snapshot.contact,
        date: snapshot.date,
        rows: snapshot.rows,
        updatedAt: Date.now(),
      });
    },
    [userId],
  );

  // 提交中刷新/关页前拦一次，避免请求发出一半就被打断（PRD 第 8 节）
  useEffect(() => {
    if (!submitting) return undefined;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [submitting]);

  // ------------------------------------------------------------ 焦点
  const focusField = useCallback((rowKey: string, field: RowField) => {
    const element = document.getElementById(`f-${rowKey}-${field}`) as HTMLInputElement | null;
    if (!element) return;
    element.focus();
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, []);

  const focusContact = useCallback(() => {
    const element = document.getElementById('f-contact') as HTMLInputElement | null;
    if (!element) return;
    element.focus();
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    const element = document.getElementById(`f-${target.key}-${target.field}`) as HTMLInputElement | null;
    element?.focus();
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [state.rows.length]);

  // ------------------------------------------------------------ 行操作
  const addRow = useCallback(() => {
    const row = createRow();
    pendingFocus.current = { key: row.key, field: 'name' };
    dispatch({ type: 'insert', row });
  }, []);

  const removeRow = useCallback(
    (key: string) => {
      if (rowsRef.current.length <= 1) {
        showToast('至少保留一条');
        return;
      }
      dispatch({ type: 'remove', key });
    },
    [showToast],
  );

  const copyRow = useCallback(
    (key: string) => {
      const source = rowsRef.current.find((row) => row.key === key);
      if (!source) return;
      // 复制产品与价格，数量回到默认 1（后端不接受 0 件）
      const row = createRow({
        name: source.name,
        buyPrice: source.buyPrice,
        sellPrice: source.sellPrice,
        number: '1',
        otherCost: source.otherCost,
        priceHint: source.priceHint,
      });
      dispatch({ type: 'insert', row });
      showToast('已复制本行');
    },
    [showToast],
  );

  const updateContact = useCallback((value: string) => {
    dispatch({ type: 'setContact', contact: value });
    // 用户一动，红色的「请填写姓名」立即消失
    setContactError(null);
    setSuggest((current) => (current && current.field === 'contact' ? { ...current, keyword: value } : current));
  }, []);

  const updateRow = useCallback((rowKey: string, field: RowField, value: string) => {
    if (field === 'name') {
      dispatch({ type: 'patch', key: rowKey, patch: { name: value } });
      setSuggest((current) => (current && current.rowKey === rowKey ? { ...current, keyword: value } : current));
      return;
    }
    // 用户动过价格/数量后，「上次 11-28」的来源标注立即失效
    dispatch({ type: 'patch', key: rowKey, patch: { [field]: value, priceHint: undefined } as Partial<Row> });
  }, []);

  // ------------------------------------------------------------ 联想
  const contactOptions = useMemo<NameOption[]>(
    () => reference.contacts.map((item) => ({ name: item.name, hint: formatRelativeDay(item.lastOrderTime) })),
    [reference.contacts],
  );
  const productOptions = useMemo<NameOption[]>(
    () => reference.products.map((item) => ({ name: item.name })),
    [reference.products],
  );

  const suggestOptions = useMemo(() => {
    if (!suggest) return EMPTY_OPTIONS;
    const source = suggest.field === 'contact' ? contactOptions : productOptions;
    return suggestNames(source, suggest.keyword, 5);
  }, [suggest, contactOptions, productOptions]);

  const contactNames = reference.contactNames;
  const productNames = reference.productNames;

  const handleFocusField = useCallback((rowKey: string, field: RowField) => {
    if (field !== 'name') {
      setSuggest(null);
      return;
    }
    const row = rowsRef.current.find((item) => item.key === rowKey);
    setSuggest({ rowKey, field, keyword: row?.name ?? '' });
  }, []);

  /** 顶部姓名格：focus 即出最近联系人 */
  const handleFocusContact = useCallback(() => {
    const input = document.getElementById('f-contact') as HTMLInputElement | null;
    setSuggest({ rowKey: CONTACT_KEY, field: 'contact', keyword: input?.value ?? '' });
  }, []);

  /** 带出上次价格（PRD 6.2.2）：只在 90 天内有记录时带出，并标注来源日期 */
  const applyProduct = useCallback(
    (rowKey: string, productName: string) => {
      const product = reference.priceOf(productName);
      const row = rowsRef.current.find((item) => item.key === rowKey);
      if (!product) {
        dispatch({ type: 'patch', key: rowKey, patch: { name: productName } });
        return;
      }
      const days = product.lastOrderTime ? Math.abs(dayjs(product.lastOrderTime).diff(dayjs(), 'day')) : 0;
      if (product.lastOrderTime && days > 90) {
        dispatch({ type: 'patch', key: rowKey, patch: { name: productName } });
        return;
      }
      dispatch({
        type: 'patch',
        key: rowKey,
        patch: {
          name: productName,
          buyPrice: product.buyPrice || row?.buyPrice || '',
          sellPrice: product.sellPrice || row?.sellPrice || '',
          otherCost: product.otherCost || '0',
          number: row && row.number && row.number !== '1' ? row.number : product.number || '1',
          priceHint: formatMonthDay(product.lastOrderTime),
        },
      });
    },
    [reference],
  );

  const handlePickSuggest = useCallback(
    (name: string) => {
      const current = suggestRef.current;
      if (!current) return;
      if (current.field === 'contact') {
        dispatch({ type: 'setContact', contact: name });
        setContactError(null);
        setSuggest(null);
        // 姓名填完直接进第一条明细的产品名
        const first = rowsRef.current[0];
        if (first) focusField(first.key, 'name');
        return;
      }
      applyProduct(current.rowKey, name);
      setSuggest(null);
      focusField(current.rowKey, 'buyPrice');
    },
    [applyProduct, focusField],
  );

  const handleEnter = useCallback(
    (rowKey: string, field: RowField) => {
      const index = FIELD_ORDER.indexOf(field);
      if (index === FIELD_ORDER.length - 1) {
        addRow();
        return;
      }
      focusField(rowKey, FIELD_ORDER[index + 1]);
    },
    [addRow, focusField],
  );

  const dismissPrompt = useCallback((key: string) => {
    setPrompts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  // ------------------------------------------------------------ 失焦：带价 + 名称提醒
  const handleBlurField = useCallback(
    (rowKey: string, field: RowField) => {
      setSuggest(null);
      const row = rowsRef.current.find((item) => item.key === rowKey);
      if (!row || field !== 'name') return;

      // 手打的产品名正好是已有产品时，同样带出上次价格
      if (row.name.trim() && !row.buyPrice && !row.sellPrice) {
        applyProduct(rowKey, row.name.trim());
      }

      const value = row.name.trim();
      if (!value) return;
      const similar = findSimilarName(value, productNames);
      if (similar.type !== 'pinyin' && similar.type !== 'near') return;
      // 同一名称当天被忽略 3 次后不再提示，否则提示会被养成「无脑点忽略」
      if ((ignoreCountsRef.current[value] || 0) >= 3) return;

      setPrompts((current) => ({ ...current, [rowKey]: { target: similar.target as string, field, value } }));
    },
    [applyProduct, productNames],
  );

  /** 姓名失焦：整单只有一个客户，提示条挂在顶部，不占卡片位置 */
  const handleBlurContact = useCallback(() => {
    setSuggest(null);
    const value = latestRef.current.contact.trim();
    if (!value) return;
    const similar = findSimilarName(value, contactNames);
    if (similar.type !== 'pinyin' && similar.type !== 'near') return;
    if ((ignoreCountsRef.current[value] || 0) >= 3) return;
    setPrompts((current) => ({
      ...current,
      [CONTACT_KEY]: { target: similar.target as string, field: 'contact', value },
    }));
  }, [contactNames]);

  const promptMap = useMemo(() => {
    const map: Record<string, CardPrompt> = {};
    Object.entries(prompts).forEach(([rowKey, item]) => {
      if (rowKey === CONTACT_KEY) return;
      map[rowKey] = {
        text: `已有「${item.target}」，是不是打错了？`,
        actionText: `替换为${item.target}`,
        onAction: () => {
          dispatch({ type: 'patch', key: rowKey, patch: { name: item.target as string } });
          dismissPrompt(rowKey);
        },
        onIgnore: () => {
          bumpIgnoreCount(todayKey(), item.value);
          ignoreCountsRef.current[item.value] = (ignoreCountsRef.current[item.value] || 0) + 1;
          dismissPrompt(rowKey);
        },
      };
    });
    return map;
  }, [prompts, dismissPrompt]);

  const contactPrompt = useMemo<CardPrompt | undefined>(() => {
    const item = prompts[CONTACT_KEY];
    if (!item) return undefined;
    return {
      text: `已有「${item.target}」，是同一个客户吗？`,
      actionText: `替换为${item.target}`,
      onAction: () => {
        dispatch({ type: 'setContact', contact: item.target as string });
        dismissPrompt(CONTACT_KEY);
      },
      onIgnore: () => {
        bumpIgnoreCount(todayKey(), item.value);
        ignoreCountsRef.current[item.value] = (ignoreCountsRef.current[item.value] || 0) + 1;
        dismissPrompt(CONTACT_KEY);
      },
    };
  }, [prompts, dismissPrompt]);

  // ------------------------------------------------------------ 提交
  const summary = useMemo(() => summarize(state.rows), [state.rows]);

  const submitBatch = useCallback(async () => {
    if (submitting) return;
    if (rowsRef.current.length > 500) {
      showToast('一批最多 500 条');
      return;
    }

    const orders = buildBatchOrders(rowsRef.current, state.date, state.contact);
    if (!requestIdRef.current) {
      requestIdRef.current = generateRequestId(userId);
    }
    const requestId = requestIdRef.current;

    setSubmitting(true);
    try {
      const result = await createOrderBatch(requestId, orders);
      if (!result || !Array.isArray(result.orderIds) || result.orderIds.length !== orders.length) {
        showToast('提交结果异常，请联系管理员核对');
        return;
      }

      skipSaveRef.current = true;
      removeDraft(userId, draftIdRef.current);
      clearActiveDraftId(userId);
      const contact = state.contact.trim();
      showToast(contact ? `已录入${contact} ${orders.length} 条` : `已录入 ${orders.length} 条`);
      window.setTimeout(() => {
        navigate('/mobile/orders', {
          replace: true,
          // 带上录入日期：首页日期档位若比这天更窄，会自动放宽到刚录的单可见的档
          state: { highlightIds: result.orderIds, highlightDate: state.date },
        });
      }, 900);
    } catch (error) {
      const message = (error as { message?: string })?.message || '';

      // 提交编号复用到不同内容：绝不静默重提，先让用户去列表确认
      if (message.includes('提交编号')) {
        requestIdRef.current = generateRequestId(userId);
        setConflictOpen(true);
        return;
      }

      // 断网：整批进待同步队列，不报红错
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const { ok, full } = appendOutbox(userId, { requestId, date: state.date, orders, createdAt: Date.now() });
        if (full) {
          showToast('待同步的批次已达 20 条，请先到首页处理');
          return;
        }
        if (!ok) {
          showToast('本地存储不足，请清理后重试');
          return;
        }
        skipSaveRef.current = true;
        removeDraft(userId, draftIdRef.current);
        clearActiveDraftId(userId);
        showToast('已存入待同步，联网后自动提交');
        window.setTimeout(() => navigate('/mobile/orders', { replace: true }), 900);
        return;
      }

      // 其它失败：保留页面与草稿，沿用同一个 requestId 重试
      showToast('网络较慢，可重试');
    } finally {
      setSubmitting(false);
    }
  }, [navigate, showToast, state.contact, state.date, submitting, userId]);

  const handleSubmit = () => {
    // 姓名是整单唯一的，先定位到顶部那一格
    const contactErrorText = validateContact(state.contact);
    if (contactErrorText) {
      setContactError(contactErrorText);
      setShakeContact(true);
      window.setTimeout(() => setShakeContact(false), 400);
      focusContact();
      showToast(contactErrorText);
      return;
    }

    const errors = validateRows(rowsRef.current);
    if (Object.keys(errors).length) {
      dispatch({ type: 'errors', errors });
      const first = rowsRef.current.find((row) => errors[row.key]);
      if (first) {
        setShakeKey(first.key);
        window.setTimeout(() => setShakeKey(null), 400);
        focusField(first.key, 'name');
        showToast(errors[first.key]);
      }
      return;
    }

    // 本批包含词表外的客户时集中提示一次，不逐格打断
    const contact = state.contact.trim();
    if (contact && !contactNames.includes(contact)) {
      setNewNames([contact]);
      return;
    }

    submitBatch();
  };

  const discardDraft = () => {
    removeDraft(userId, draftIdRef.current);
    const id = `d${Date.now().toString(36)}`;
    draftIdRef.current = id;
    saveActiveDraftId(userId, id);
    setRestoredAt(null);
    setDiscardOpen(false);
    setContactError(null);
    dispatch({ type: 'reset', contact: '', date: dayjs().format('YYYY-MM-DD'), rows: [createRow()] });
  };

  return (
    <div className={styles.page}>
      <AppBar
        title="录入订单"
        right={
          <button type="button" className={styles.navText} onClick={() => navigate('/mobile/orders/drafts')}>
            草稿箱
          </button>
        }
      />
      <DateChips value={state.date} onChange={(date) => dispatch({ type: 'setDate', date })} />

      {/* 一次录入 = 一个客户：姓名在整页只出现这一次，提交时写到每一条明细上 */}
      <div className={styles.contactBar}>
        <label className={styles.contactLabel} htmlFor="f-contact">
          客户
        </label>
        <div
          className={`${styles.contactField} ${contactError ? styles.contactFieldError : ''} ${
            shakeContact ? styles.shake : ''
          }`}
        >
          <input
            id="f-contact"
            ref={contactRef}
            className={styles.contactInput}
            value={state.contact}
            placeholder="姓名"
            enterKeyHint="next"
            autoComplete="off"
            aria-label="客户姓名"
            aria-invalid={!!contactError}
            onChange={(event) => updateContact(event.target.value)}
            onFocus={handleFocusContact}
            onBlur={handleBlurContact}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const first = state.rows[0];
              if (first) focusField(first.key, 'name');
            }}
          />
          {suggest && suggest.field === 'contact' ? (
            <NameSuggest
              options={suggestOptions}
              keyword={suggest.keyword}
              activeIndex={0}
              anchorRef={contactRef}
              wide
              onPick={handlePickSuggest}
            />
          ) : null}
        </div>
        <span className={styles.contactCount}>{state.rows.length} 条</span>
      </div>

      {contactError ? <div className={styles.contactError}>{contactError}</div> : null}

      {contactPrompt ? (
        <div className={styles.contactPrompt}>
          <span className={styles.contactPromptText}>{contactPrompt.text}</span>
          <button type="button" className={styles.contactPromptAction} onClick={contactPrompt.onAction}>
            {contactPrompt.actionText}
          </button>
          <button type="button" className={styles.contactPromptIgnore} onClick={contactPrompt.onIgnore}>
            忽略
          </button>
        </div>
      ) : null}

      {restoredAt ? (
        <div className={styles.banner}>
          <span>已恢复 {dayjs(restoredAt).format('HH:mm')} 的草稿</span>
          <button type="button" onClick={() => setDiscardOpen(true)}>
            放弃
          </button>
        </div>
      ) : null}
      {storageWarn ? <div className={`${styles.banner} ${styles.bannerWarn}`}>存储空间不足，请先处理草稿</div> : null}

      <div className={styles.scroll}>
        <div className={styles.rows}>
          {state.rows.map((row, index) => (
            <OrderCard
              key={row.key}
              index={index + 1}
              row={row}
              total={state.rows.length}
              error={state.errors[row.key]}
              shake={shakeKey === row.key}
              prompt={promptMap[row.key]}
              suggestField={
                suggest && suggest.rowKey === row.key && suggest.field !== 'contact' ? suggest.field : null
              }
              suggestOptions={suggest && suggest.rowKey === row.key ? suggestOptions : EMPTY_OPTIONS}
              suggestKeyword={suggest && suggest.rowKey === row.key ? suggest.keyword : ''}
              suggestActive={0}
              onPickSuggest={handlePickSuggest}
              onChange={updateRow}
              onEnter={handleEnter}
              onFocusField={handleFocusField}
              onBlurField={handleBlurField}
              onCopy={copyRow}
              onRemove={removeRow}
            />
          ))}
        </div>
        <button type="button" className={styles.addRow} onClick={addRow}>
          <PlusIcon />
          再加一条
        </button>
      </div>

      <BottomDock summary={summary} submitting={submitting} onSubmit={handleSubmit} />

      <Toast text={toastText} />

      <Sheet
        open={!!newNames}
        title="将新建以下客户"
        description={
          <>
            {newNames?.join('、')}
            <br />
            确认名称没有打错后再提交。
          </>
        }
        confirmText="仍要提交"
        cancelText="返回检查"
        onCancel={() => setNewNames(null)}
        onConfirm={() => {
          setNewNames(null);
          submitBatch();
        }}
      />

      <Sheet
        open={conflictOpen}
        title="这批订单可能已提交过"
        description="提交编号已被使用，请先到订单列表确认，避免重复录入。"
        confirmText="去列表确认"
        cancelText="留在本页"
        onCancel={() => setConflictOpen(false)}
        onConfirm={() => {
          setConflictOpen(false);
          navigate('/mobile/orders');
        }}
      />

      <Sheet
        open={discardOpen}
        title="放弃这份草稿？"
        description="放弃后这一批已填内容会被清空，且不可恢复。"
        confirmText="放弃草稿"
        cancelText="继续填写"
        danger
        onCancel={() => setDiscardOpen(false)}
        onConfirm={discardDraft}
      />
    </div>
  );
};

export default EntryPage;
