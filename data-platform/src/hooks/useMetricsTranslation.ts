import { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { getMetricsMap, getDomainsMap, getTaskDetailMap, getBrandMap } from '../api';
import japanese from '../locales/ja/evaluationLabels.json';
import bundled from '../locales/en/evaluationLabels.json';
import { vehicleDisplayName } from '../data/vehicleTerms';
import { getSubCategoryEnName, lookupMetric } from '../pages/vehicle-scores/metricsHierarchy';

const brandNames: Record<string, string> = {
  '蔚来': 'NIO', '理想': 'Li Auto', '极氪': 'ZEEKR', '小鹏': 'XPENG',
  '魏牌': 'WEY', '红旗': 'HONGQI', '领克': 'Lynk & Co',
};
let metricsCache: Record<string, string> = bundled.metrics;
let domainsCache: Record<string, string> = bundled.domains;
let tasksCache: Record<string, string> = bundled.tasks;
let brandsCache: Record<string, string> = { ...bundled.brands, ...brandNames };
let loaded = false;
let fetchPromise: Promise<void> | null = null;

function ensureLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (fetchPromise) return fetchPromise;
  fetchPromise = Promise.all([getMetricsMap(), getDomainsMap(), getTaskDetailMap(), getBrandMap()])
    .then(([m, d, tk, b]) => {
      metricsCache = { ...metricsCache, ...m };
      domainsCache = { ...domainsCache, ...d };
      tasksCache = { ...tasksCache, ...tk };
      brandsCache = { ...brandsCache, ...b, ...brandNames };
      loaded = true;
    })
    .catch(() => {
      metricsCache = metricsCache || {};
      domainsCache = domainsCache || {};
      tasksCache = tasksCache || {};
      brandsCache = brandsCache || {};
    });
  return fetchPromise;
}

/**
 * 把 brand_model（如「问界M9」）按品牌前缀译成英文（「Aito M9」）。
 * 前缀映射来自后端 brand-map；型号后缀（M9/YU7/ET5…）原样保留。
 * 长前缀优先，避免「吉利」截断「吉利银河」。
 */
function translateBrandModel(brandModel: string, map: Record<string, string>): string {
  if (!brandModel) return brandModel;
  const bm = brandModel.trim();
  if (map[bm]) return map[bm]; // 完整命中
  const prefixes = Object.keys(map).sort((a, b) => b.length - a.length);
  for (const zh of prefixes) {
    if (bm.startsWith(zh)) {
      const en = map[zh];
      const suffix = bm.slice(zh.length);
      if (!suffix) return en;
      // 英文前缀与型号后缀之间补空格（除非前缀已以空格/连字符结尾）
      return /[\s-]$/.test(en) ? `${en}${suffix}` : `${en} ${suffix}`;
    }
  }
  return brandModel;
}

export function useMetricsTranslation() {
  const { language } = useLanguage();
  const [ready, setReady] = useState(loaded);

  useEffect(() => {
    if (!ready) {
      ensureLoaded().then(() => setReady(true));
    }
  }, [ready]);

  // 指标名 中→英
  const tm = useCallback((name: string, code?: string): string => {
    if (language === 'zh' || !metricsCache) return name;
    if (language === 'ja') {
      const labels: Record<string, string> = japanese.metrics;
      const canonical = lookupMetric(code || name)?.metric.name;
      return labels[name] || (canonical && labels[canonical]) || name;
    }
    return metricsCache[name] || (name === '其它' ? 'Other metrics' : getSubCategoryEnName(name));
  }, [language, ready]);

  // 功能域 中→英
  const td = useCallback((name: string): string => {
    if (language === 'zh' || !domainsCache) return name;
    if (language === 'ja' && Object.prototype.hasOwnProperty.call(japanese.domains,name)) return (japanese.domains as Record<string,string>)[name];
    return domainsCache[name] || name;
  }, [language, ready]);

  // 任务类型(task_detail) 中→英
  const tt = useCallback((name: string): string => {
    if (language === 'zh' || !tasksCache) return name;
    if (language === 'ja' && Object.prototype.hasOwnProperty.call(japanese.tasks,name)) return (japanese.tasks as Record<string,string>)[name];
    return tasksCache[name] || name;
  }, [language, ready]);

  // 已登记车型读取三语显示名，其他车型使用品牌映射。
  const tv = useCallback((brandModel: string): string => {
    if (!brandModel) return brandModel;
    const canonicalName = vehicleDisplayName(brandModel, language);
    if (canonicalName) return canonicalName;
    if (language === 'zh' || !brandsCache) return brandModel;
    return translateBrandModel(brandModel, brandsCache);
  }, [language, ready]);

  return { tm, td, tt, tv, ready };
}
