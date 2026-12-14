(() => {
  "use strict";
  const DATE_KEY = "performanceMetricsDate";
  function japanDateKey(timestamp = Date.now()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }
  function ensureCurrentDay(storage, today = japanDateKey()) {
    const base = storage && typeof storage === "object" ? storage : {};
    const storedDate = typeof base[DATE_KEY] === "string" ? base[DATE_KEY] : "";
    if (!storedDate) {
      // First upgrade: infer whether legacy records already cross the current JST date.
      const records = [
        ...(Array.isArray(base.performanceMetrics) ? base.performanceMetrics : []),
        ...(Array.isArray(base.criticalPerformanceMetrics) ? base.criticalPerformanceMetrics : [])
      ];
      const hasStaleOrUnknownDate = records.some(record => {
        const at = Number(record?.at);
        return !Number.isFinite(at) || japanDateKey(at) !== today;
      });
      if (!hasStaleOrUnknownDate) {
        return { changed: true, migrated: true, reset: false, values: { [DATE_KEY]: today } };
      }
      return {
        changed: true, migrated: true, reset: true,
        values: {
          [DATE_KEY]: today,
          performanceMetrics: [],
          criticalPerformanceMetrics: [],
          performanceMetricsBytes: 2,
          criticalPerformanceMetricsBytes: 2,
          performanceMetricsSchemaVersion: globalThis.MellojoyPerformanceLogUtils?.SCHEMA_VERSION ?? 2
        }
      };
    }
    if (storedDate === today) return { changed: false, migrated: false, values: {} };
    return {
      changed: true, migrated: false,
      values: {
        [DATE_KEY]: today,
        performanceMetrics: [],
        criticalPerformanceMetrics: [],
        performanceMetricsBytes: 2,
        criticalPerformanceMetricsBytes: 2,
        performanceMetricsSchemaVersion: globalThis.MellojoyPerformanceLogUtils?.SCHEMA_VERSION ?? 2
      }
    };
  }
  globalThis.MellojoyDailyMetricResetUtils = Object.freeze({ DATE_KEY, japanDateKey, ensureCurrentDay });
})();