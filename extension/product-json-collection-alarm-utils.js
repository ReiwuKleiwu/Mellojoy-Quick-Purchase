(function (root) {
  function decideRecovery(input = {}) {
    const scheduledDate = String(input.scheduledDate || "");
    const today = String(input.today || "");
    const clock = String(input.clock || "");
    const state = String(input.state || "");
    const scheduledFor = Number(input.scheduledFor);
    const now = Number(input.now);
    const alarmExists = input.alarmExists === true;
    // The collection shares the monitoring window ("HH:MM" JST).
    const windowStart = String(input.windowStart || "11:55");
    const windowEnd = String(input.windowEnd || "12:10");

    if (!scheduledDate || state === "cancelled" || state === "completed" ||
        state === "partial" || state === "error" || state === "expired") {
      return { action: "none", reason: "no-active-schedule" };
    }
    if (scheduledDate !== today) {
      return { action: "clear-stale", reason: "scheduled-date-mismatch" };
    }
    if (clock >= windowEnd) {
      return { action: "expire", reason: "collection-window-ended" };
    }
    if (state !== "scheduled") {
      return { action: "none", reason: state === "running" ? "already-running-or-interrupted" : "not-scheduled" };
    }
    if (clock < windowStart) {
      if (alarmExists) return { action: "none", reason: "alarm-already-armed" };
      if (!Number.isFinite(scheduledFor) || scheduledFor <= 0) {
        return { action: "expire", reason: "scheduled-time-missing" };
      }
      return { action: "ensure-alarm", when: scheduledFor, reason: "alarm-missing-before-window" };
    }
    if (Number.isFinite(scheduledFor) && scheduledFor > now) {
      return alarmExists
        ? { action: "none", reason: "scheduled-time-not-reached" }
        : { action: "ensure-alarm", when: scheduledFor, reason: "scheduled-time-not-reached" };
    }
    return { action: "run-now", reason: alarmExists ? "missed-alarm-recovery" : "missing-alarm-recovery" };
  }

  root.MellojoyProductJsonCollectionAlarmUtils = Object.freeze({ decideRecovery });
})(globalThis);
