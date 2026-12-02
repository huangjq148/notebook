import { match, pinyin } from 'pinyin-pro';
import type { NameOption, NameSimilarity } from './types';

// 客户名与产品名是本系统仅有的两个维度，打错一个字就会多出一条「张山」，
// 同一个人的历史金额被拆成两半。这里只做两件事：联想优先、明显打错时提醒。

/** 拼音首字母 + 全拼都能命中（复用 PinyinMatchInput 的 match 逻辑） */
export const matchPinyin = (text: string, keyword: string): boolean => {
  const query = keyword.trim();
  if (!query) return false;
  try {
    return !!match(text, query)?.length;
  } catch {
    return false;
  }
};

/** 名称的无声调全拼，用于判断「李丽 / 李莉」这类同音不同字 */
const pinyinCache = new Map<string, string>();

export const pinyinKey = (text: string): string => {
  const key = text.trim();
  const cached = pinyinCache.get(key);
  if (cached !== undefined) return cached;
  const value = pinyin(key, { toneType: 'none', type: 'array' }).join('').toLowerCase();
  // 名称集合不大，缓存下来避免每次失焦把几百个名字重新转一遍
  if (pinyinCache.size > 2000) pinyinCache.clear();
  pinyinCache.set(key, value);
  return value;
};

const levenshtein = (a: string, b: string): number => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
};

/**
 * 名称相似度判定（PRD 6.2.8 表格）
 * - 完全一致：静默通过（确实是同一个）
 * - 拼音相同：提示「已有『李丽』，是同一个吗？」
 * - 编辑距离 ≤ 1 且名称 ≥ 3 字：提示「已有『王小明』，是不是打错了？」
 *
 * 2 字姓名（张三 / 张山 / 章三）不做编辑距离判断：区分度太低，误提示比不提示更烦。
 */
export const findSimilarName = (value: string, names: string[]): NameSimilarity => {
  const target = value.trim();
  if (!target) return { type: 'none' };

  for (const name of names) {
    if (name === target) return { type: 'same', target: name };
  }

  const targetPinyin = pinyinKey(target);
  for (const name of names) {
    if (name.length > 1 && pinyinKey(name) === targetPinyin) {
      return { type: 'pinyin', target: name };
    }
  }

  if (Array.from(target).length >= 3) {
    for (const name of names) {
      if (Array.from(name).length >= 3 && levenshtein(name, target) <= 1) {
        return { type: 'near', target: name };
      }
    }
  }

  return { type: 'none' };
};

/**
 * 联想候选项（PRD 6.2.8）：聚焦即出 5 条，输入后按匹配质量排序。
 * 产品名的「包含匹配」加了长度差护栏，避免「苹果」命中「苹果手机壳」。
 */
export const suggestNames = (options: NameOption[], keyword: string, limit = 5): NameOption[] => {
  const query = keyword.trim();
  if (!query) return options.slice(0, limit);

  const scored: { option: NameOption; score: number }[] = [];
  for (const option of options) {
    const name = option.name;
    let score = 0;
    if (name === query) {
      score = 100;
    } else if (name.startsWith(query)) {
      score = 90;
    } else if (name.includes(query) && name.length - query.length <= 3) {
      score = 80;
    } else if (matchPinyin(name, query)) {
      score = 70;
    }
    if (score > 0) {
      scored.push({ option, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.option.name.length - b.option.name.length);
  return scored.slice(0, limit).map((item) => item.option);
};

/** 「3 天前」「今天」这类相对时间，用于联想列表右侧微标签 */
export const formatRelativeDay = (dateText?: string): string | undefined => {
  if (!dateText) return undefined;
  const day = dateText.slice(0, 10);
  const target = new Date(`${day}T00:00:00`);
  if (Number.isNaN(target.getTime())) return undefined;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - target.getTime()) / 86400000);

  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff > 1 && diff < 30) return `${diff} 天前`;
  if (diff < 0) return '预订';
  return `${day.slice(5).replace('-', '/')}`;
};

/** 「上次 11-28」标签用的月-日 */
export const formatMonthDay = (dateText?: string): string | undefined => {
  if (!dateText) return undefined;
  const day = dateText.slice(0, 10);
  return day.length === 10 ? day.slice(5) : undefined;
};
