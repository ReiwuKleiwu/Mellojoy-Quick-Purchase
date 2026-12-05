// 監視通信だけを対象にしたAbort・世代管理。購入前照合/カートPOSTでは使用しない。
(() => {
  function createRequestGate() {
    let generation = 0;
    const active = new Set();
    function begin(expectedGeneration) {
      if (expectedGeneration !== undefined && expectedGeneration !== generation) return null;
      const entry = { generation, controller: new AbortController(), invalidated: false, finished: false };
      active.add(entry);
      return Object.freeze({
        generation: entry.generation,
        controller: entry.controller,
        isCurrent: () => !entry.invalidated && entry.generation === generation,
        isInvalidated: () => entry.invalidated || entry.generation !== generation,
        finish() {
          if (entry.finished) return;
          entry.finished = true;
          active.delete(entry);
        }
      });
    }
    function invalidate() {
      generation += 1;
      for (const entry of active) {
        entry.invalidated = true;
        entry.controller.abort();
      }
      active.clear();
      return generation;
    }
    return Object.freeze({ begin, invalidate, getGeneration: () => generation, getActiveCount: () => active.size });
  }
  globalThis.MellojoyMonitorNetwork = Object.freeze({ createRequestGate });
})();
