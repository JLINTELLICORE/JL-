// frontend/src/callbackEngine.js
// Pure helper functions for the Callback Management & Reminder system.
// This file does NOT read or write localStorage and does NOT touch React.

export const CALLBACK_STATUS = {
    PENDING: "Pending",
    UPCOMING: "Upcoming",
    DUE_NOW: "Due Now",
    COMPLETED: "Completed",
    RESCHEDULED: "Rescheduled",
    MISSED: "Missed",
    CUSTOMER_UNAVAILABLE: "Customer Unavailable"
};

// Statuses after which a callback is finished and must never trigger reminders.
export const CLOSED_STATUSES = [
    CALLBACK_STATUS.COMPLETED,
    CALLBACK_STATUS.MISSED,
    CALLBACK_STATUS.CUSTOMER_UNAVAILABLE
];

// Reminder is shown this long before the scheduled time (1 hour).
export const REMINDER_LEAD_MS = 60 * 60 * 1000;

// Safely convert a stored value into a valid Date, or null.
export function parseDue(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
}

// Only follow-ups created from "Callback Requested" are customer callbacks.
// Older follow-ups (No Answer / Interested) do not have this flag and are ignored.
export function isCustomerCallback(item) {
    return Boolean(item) && item.isCustomerCallback === true;
}

// A callback is "open" while the representative still has to act on it.
export function isCallbackOpen(item) {
    return (
        isCustomerCallback(item) &&
        item.status !== "Completed" &&
        !CLOSED_STATUSES.includes(item.callbackStatus)
    );
}

// Status to DISPLAY. Closed statuses come from storage;
// Pending / Upcoming / Due Now are calculated from the clock.
export function getCallbackPhase(item, now = new Date()) {
    if (!isCustomerCallback(item)) return null;

    if (CLOSED_STATUSES.includes(item.callbackStatus)) {
        return item.callbackStatus;
    }
    if (item.status === "Completed") return CALLBACK_STATUS.COMPLETED;

    const due = parseDue(item.dueAt);
    if (!due) return CALLBACK_STATUS.PENDING;

    const diff = due.getTime() - now.getTime();
    if (diff <= 0) return CALLBACK_STATUS.DUE_NOW;
    if (diff <= REMINDER_LEAD_MS) return CALLBACK_STATUS.UPCOMING;
    return CALLBACK_STATUS.PENDING;
}

// Which popup (if any) should be shown right now?
//   "hour" -> within the last hour before the callback
//   "due"  -> the callback time has been reached
//   null   -> nothing to show (too early, closed, invalid, or already acknowledged)
// Acknowledgements are stored against the exact dueAt value, so after a
// reschedule (new dueAt) the reminders automatically work again.
export function getReminderStage(item, now = new Date()) {
    if (!isCallbackOpen(item)) return null;

    const due = parseDue(item.dueAt);
    if (!due) return null;

    const diff = due.getTime() - now.getTime();

    if (diff <= 0) {
        return item.dueAckFor === item.dueAt ? null : "due";
    }
    if (diff <= REMINDER_LEAD_MS) {
        return item.hourAckFor === item.dueAt ? null : "hour";
    }
    return null;
}

// Convert milliseconds into text such as "42 min 10 sec" or "Due now".
export function formatCountdown(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "Due now";

    const totalSeconds = Math.floor(ms / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (days > 0) return `${days}d ${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes} min ${seconds} sec`;
}

// Format a stored ISO date for display, e.g. "16 Dec 2026, 4:00 PM".
export function formatCallbackTime(value) {
    const d = parseDue(value);
    if (!d) return "Invalid date";
    return d.toLocaleString([], {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

// Convert a Date into the "YYYY-MM-DDTHH:mm" text that
// <input type="datetime-local"> expects, in the user's local time zone.
export function toLocalInputValue(date = new Date()) {
    const d = parseDue(date);
    if (!d) return "";
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
}