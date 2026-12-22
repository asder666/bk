/* BK Shift — учёт смен, зарплаты и выплат */
import * as cloud from "./cloud.js";

const KEY = {
  shifts: "bk_shifts",
  rates: "bk_rates",
  paydays: "bk_paydays",
  plans: "bk_plans",
  adjustments: "bk_adjustments",
  // Preserve old backup entries without exposing template tools.
  templates: "bk_templates",
  settings: "bk_settings",
  timer: "bk_timer",
};

const VERSION = "3.0";
const MONTHS = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];
const MONTHS_GEN = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const WEEKDAYS_FULL = [
  "воскресенье", "понедельник", "вторник", "среда",
  "четверг", "пятница", "суббота",
];

const DEFAULT_SETTINGS = {
  theme: "system",
  accent: "bk",
  name: "",
  night: { enabled: false, from: "22:00", to: "06:00", percent: 20, fromDate: "" },
};

const state = {
  screen: "shifts",
  month: startOfMonth(new Date()),
  selDate: dayKey(new Date()),
  report: { period: "month", anchor: startOfMonth(new Date()) },
  pay: { month: monthOf(new Date()), view: "calc" },
  undo: null,
  cloudUser: null,
};

const data = {
  shifts: [],
  rates: [],
  paydays: [],
  plans: [],
  adjustments: [],
  templates: [],
  settings: { ...DEFAULT_SETTINGS },
  timer: null,
};

/* ------------------------------------------------------------------ */
/* utils                                                              */
/* ------------------------------------------------------------------ */

function $(sel, root = document) {
  return root.querySelector(sel);
}

function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function monthOf(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addMonths(d, n) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function parseDay(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(d, n) {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + n);
  return copy;
}

function startOfWeek(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (copy.getDay() + 6) % 7;
  return addDays(copy, -wd);
}

function money(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString("ru-RU").replace(/\u00a0/g, " ") + " ₽";
}

function moneyNum(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString("ru-RU").replace(/\u00a0/g, " ");
}

function hours(mins) {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (!mm) return `${h} ч`;
  if (!h) return `${mm} м`;
  return `${h} ч ${mm} м`;
}

function hoursShort(mins) {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (!mm) return `${h}ч`;
  if (!h) return `${mm}м`;
  return `${h}ч ${mm}м`;
}

function hoursTick(mins) {
  const m = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (!mm) return h + "ч";
  if (!h) return mm + "м";
  return h + "ч" + pad(mm);
}

function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

function monthTitle(key) {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function dateTitle(key) {
  const d = parseDay(key);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}

function dateTitleFull(key) {
  const d = parseDay(key);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/* ------------------------------------------------------------------ */
/* storage                                                            */
/* ------------------------------------------------------------------ */

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === "") return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

let storageError = false;
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    storageError = true;
    document.querySelector("#storage-warning").hidden = false;
  }
}

function saveAll() {
  write(KEY.shifts, data.shifts);
  write(KEY.rates, data.rates);
  write(KEY.paydays, data.paydays);
  write(KEY.plans, data.plans);
  write(KEY.adjustments, data.adjustments);
  write(KEY.templates, data.templates);
  write(KEY.settings, data.settings);
  write(KEY.timer, data.timer);
  cloud.schedulePush(exportPayload(), () => toast("Облако недоступно. Данные сохранены в браузере"));
}

function loadAll() {
  data.shifts = asArray(read(KEY.shifts, []));
  data.rates = asArray(read(KEY.rates, [{ date: "2020-01-01", rate: 240 }]));
  data.paydays = asArray(read(KEY.paydays, []));
  data.plans = asArray(read(KEY.plans, []));
  data.adjustments = asArray(read(KEY.adjustments, []));
  data.templates = asArray(read(KEY.templates, []));
  data.settings = { ...DEFAULT_SETTINGS, ...(read(KEY.settings, {}) || {}) };
  data.settings.night = { ...DEFAULT_SETTINGS.night, ...(data.settings.night || {}) };
  data.timer = read(KEY.timer, null);

  if (!data.rates.length) data.rates = [{ date: "2020-01-01", rate: 240 }];
  data.rates.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  let touched = false;
  data.shifts = data.shifts
    .filter((s) => s && s.date && s.start && s.end)
    .map((s) => {
      if (!s.id) touched = true;
      return normalizeShift({ ...s, id: String(s.id || uid()) });
    });
  data.plans = data.plans
    .filter((p) => p && p.date && p.start && p.end)
    .map((p) => (p.id ? p : { ...p, id: uid() }));
  data.adjustments = data.adjustments
    .filter((a) => a && a.month && a.amount != null)
    .map((a) => (a.id ? a : { ...a, id: uid() }));
  data.paydays = data.paydays
    .filter((p) => p && p.date)
    .map((p) => (p.id ? p : { ...p, id: uid() }));
  data.templates = data.templates.filter(Boolean).map((t) => (t.id ? t : { ...t, id: uid() }));
  if (touched || data.shifts.length) write(KEY.shifts, data.shifts);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function exportPayload() {
  return {
    app: "bk-shift",
    version: VERSION,
    exportedAt: new Date().toISOString(),
    shifts: data.shifts,
    rates: data.rates,
    paydays: data.paydays,
    plans: data.plans,
    adjustments: data.adjustments,
    templates: data.templates,
    settings: data.settings,
    timer: data.timer,
  };
}

// Validate the full backup before replacing any existing record.
function validateBackup(payload) {
  const validDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && dayKey(parseDay(d)) === d;
  const validMonth = m => typeof m === "string" && /^\d{4}-(0[1-9]|1[012])$/.test(m);
  const validTime = t => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const numeric = v => (typeof v === "number" || typeof v === "string") && String(v).trim() !== "" && Number.isFinite(Number(v));
  const interval = v => validDate(v.date) && validTime(v.start) && validTime(v.end) && v.start !== v.end;
  const rules = {
    rates: r => validDate(r.date) && numeric(r.rate) && Number(r.rate) > 0,
    shifts: v => interval(v) && (!v.rate || numeric(v.rate)),
    plans: interval,
    paydays: p => validDate(p.date) && numeric(p.amount) && (!p.month || validMonth(p.month)),
    adjustments: a => validMonth(a.month) && numeric(a.amount) && ["bonus","fine"].includes(a.type),
    templates: t => validTime(t.start) && validTime(t.end),
  };
  for (const [key, valid] of Object.entries(rules)) {
    if (!(key in payload)) continue;
    const entries = payload[key];
    if (!Array.isArray(entries) || entries.some(v => !v || !valid(v))) {
      throw new Error("Проверь записи в разделе «" + key + "». Данные не изменены");
    }
  }
  if (payload.timer && !interval(payload.timer)) throw new Error("Проверь время таймера");
  const prefs = payload.settings;
  const n = prefs?.night;
  if ((prefs && typeof prefs !== "object") || (prefs?.name && typeof prefs.name !== "string") ||
      (n && ((!validTime(n.from) && n.from) || (!validTime(n.to) && n.to) ||
        (n.fromDate && !validDate(n.fromDate)) || (n.percent != null && !numeric(n.percent))))) {
    throw new Error("Проверь настройки профиля");
  }
}

function importPayload(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Некорректный файл");
  validateBackup(payload);
  const known = ["shifts", "rates", "paydays"].some((k) => Array.isArray(payload[k]));
  if (!known) throw new Error("В файле нет данных BK Shift");
  if (payload.settings && typeof payload.settings === "object") {
    data.settings = { ...DEFAULT_SETTINGS, ...payload.settings };
    data.settings.night = { ...DEFAULT_SETTINGS.night, ...(payload.settings.night || {}) };
  }
  if (Array.isArray(payload.rates)) {
    const validRates = payload.rates
      .filter((r) => r && r.date && Number(r.rate) > 0)
      .map((r) => ({ date: String(r.date), rate: Number(r.rate) }))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (validRates.length) data.rates = validRates;
  }
  if (Array.isArray(payload.shifts)) {
    data.shifts = payload.shifts
      .filter((s) => s && s.date && s.start && s.end)
      .map((s) => normalizeShift({ ...s, id: String(s.id || uid()) }));
    sortShifts();
  }
  if (Array.isArray(payload.paydays)) {
    data.paydays = payload.paydays
      .filter((p) => p && p.date && p.amount != null)
      .map((p) => ({ ...p, id: String(p.id || uid()) }));
  }
  if (Array.isArray(payload.plans)) {
    data.plans = payload.plans
      .filter((p) => p && p.date && p.start && p.end)
      .map((p) => ({ ...p, id: String(p.id || uid()) }));
  }
  if (Array.isArray(payload.adjustments)) {
    data.adjustments = payload.adjustments
      .filter((a) => a && a.month && a.amount != null)
      .map((a) => ({ ...a, id: String(a.id || uid()) }));
  }
  if (Array.isArray(payload.templates)) {
    data.templates = payload.templates
      .filter((t) => t && t.start && t.end)
      .map((t) => ({ ...t, id: t.id || uid() }));
  }
  if ("timer" in payload) {
    const t = payload.timer;
    data.timer = t && t.date && t.start && t.end ? t : null;
  }
  applyTheme();
  saveAll();
}

/* ------------------------------------------------------------------ */
/* rules                                                             */
/* ------------------------------------------------------------------ */

function rateFor(dateKeyValue) {
  const list = [...data.rates].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const found = list.find((r) => String(r.date) <= String(dateKeyValue));
  return Number(found ? found.rate : 240) || 240;
}

function currentRate() {
  return rateFor(dayKey(new Date()));
}

function durationMins(start, end) {
  const [sh, sm] = String(start).split(":").map(Number);
  const [eh, em] = String(end).split(":").map(Number);
  let total = eh * 60 + em - (sh * 60 + sm);
  if (total < 0) total += 1440;
  return total;
}

/* Правила перерывов оставлены ровно как в старом калькуляторе. */
function lunchRule(totalMins) {
  if (totalMins >= 10 * 60 + 30) return { deduct: 30, lunches: 2 };
  if (totalMins >= 8 * 60 + 30) return { deduct: 30, lunches: 1 };
  if (totalMins >= 4 * 60 + 30) return { deduct: 30, lunches: 1 };
  if (totalMins >= 2 * 60 + 15) return { deduct: 15, lunches: 0 };
  return { deduct: 0, lunches: 0 };
}

function nightMinutesOf(dateKeyValue, totalMins, start) {
  const night = data.settings.night;
  if (!night || !night.enabled || !night.from || !night.to || night.from === night.to) return 0;
  if (night.fromDate && String(dateKeyValue) < String(night.fromDate)) return 0;
  const [sh, sm] = String(start).split(":").map(Number);
  const base = parseDay(dateKeyValue);
  const from = new Date(base.getFullYear(), base.getMonth(), base.getDate(), sh, sm, 0, 0);
  const to = new Date(from.getTime() + totalMins * 60000);
  const [fh, fm] = String(night.from).split(":").map(Number);
  const [th, tm] = String(night.to).split(":").map(Number);
  let total = 0;
  const spread = Math.ceil(totalMins / 1440) + 2;
  for (let i = -1; i <= spread; i += 1) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const ws = new Date(day); ws.setHours(fh, fm, 0, 0);
    const we = new Date(day); we.setHours(th, tm, 0, 0);
    if (we <= ws) we.setDate(we.getDate() + 1);
    const a = Math.max(from.getTime(), ws.getTime());
    const b = Math.min(to.getTime(), we.getTime());
    if (b > a) total += (b - a) / 60000;
  }
  return Math.round(total);
}

function calcShift(start, end, rate, dateKeyValue) {
  const totalMins = durationMins(start, end);
  const rule = lunchRule(totalMins);
  const paidMins = Math.max(0, totalMins - rule.deduct);
  const r = Number(rate) || 0;
  const base = Math.round((paidMins / 60) * r);
  const nightMins = nightMinutesOf(dateKeyValue, totalMins, start);
  const percent = Number(data.settings.night?.percent) || 0;
  const nightPay = Math.round((nightMins / 60) * r * (percent / 100));
  return {
    totalMins,
    paidMins,
    deductMins: rule.deduct,
    bonusMins: 0,
    lunches: rule.lunches,
    rate: r,
    nightMins,
    nightPay,
    pay: base + nightPay,
  };
}

function normalizeShift(shift) {
  const calc = calcShift(shift.start, shift.end, shift.rate || rateFor(shift.date), shift.date);
  return { ...shift, ...calc };
}

function recalcAll() {
  data.shifts = data.shifts.map((s) => ({ ...s, ...calcShift(s.start, s.end, s.rate, s.date) }));
  saveAll();
}

/* ------------------------------------------------------------------ */
/* metrics                                                           */
/* ------------------------------------------------------------------ */

function shiftsOfMonth(mk) {
  return data.shifts.filter((s) => s.date.slice(0, 7) === mk);
}

function plansOfMonth(mk) {
  return data.plans.filter((p) => p.date.slice(0, 7) === mk);
}

function shiftTotals(list) {
  return list.reduce(
    (acc, s) => {
      acc.pay += Number(s.pay) || 0;
      acc.totalMins += Number(s.totalMins) || 0;
      acc.paidMins += Number(s.paidMins) || 0;
      acc.deduct += Number(s.deductMins) || 0;
      acc.lunches += Number(s.lunches) || 0;
      acc.nightMins += Number(s.nightMins) || 0;
      acc.count += 1;
      return acc;
    },
    { pay: 0, totalMins: 0, paidMins: 0, deduct: 0, lunches: 0, nightMins: 0, count: 0 },
  );
}

function plannedPay(list) {
  return list.reduce((sum, p) => sum + calcShift(p.start, p.end, rateFor(p.date), p.date).pay, 0);
}

function monthStats(mk) {
  const list = shiftsOfMonth(mk);
  const t = shiftTotals(list);
  const sorted = [...list].sort((a, b) =>
    (a.date + a.start).localeCompare(b.date + b.start));
  const last = sorted[sorted.length - 1] || null;
  const adjustments = data.adjustments.filter((a) => a.month === mk);
  const bonus = adjustments.filter((a) => a.type === "bonus").reduce((s, a) => s + Number(a.amount || 0), 0);
  const fine = adjustments.filter((a) => a.type === "fine").reduce((s, a) => s + Number(a.amount || 0), 0);
  const received = paymentsOfMonth(mk).reduce((s, p) => s + Number(p.amount || 0), 0);
  const planned = plannedPay(plansOfMonth(mk));
  const earned = t.pay + bonus - fine;
  return {
    ...t,
    lastPay: last ? Number(last.pay) || 0 : 0,
    bonus,
    fine,
    earned,
    received,
    diff: received - earned,
    planned,
    hasAdjust: adjustments.length > 0,
    avg: t.count ? Math.round(t.pay / t.count) : 0,
  };
}

function paymentsOfMonth(mk) {
  return data.paydays.filter((p) => (p.month || String(p.date).slice(0, 7)) === mk);
}

function shiftById(id) {
  return data.shifts.find((s) => s.id === id) || null;
}

function plansOn(dateKeyValue) {
  return data.plans.filter((p) => p.date === dateKeyValue);
}

function shiftsOn(dateKeyValue) {
  return data.shifts.filter((s) => s.date === dateKeyValue);
}

function sortShifts() {
  data.shifts.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/* ------------------------------------------------------------------ */
/* icons                                                             */
/* ------------------------------------------------------------------ */

const ICON = {
  watch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v3M5.5 8L4 6.5m14.5 1.5L20 6.5M12 14l3.2-4"/></svg>',
  coffee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h13v6q0 5-5 5H9q-5 0-5-5ZM17 10h1.5a3 3 0 0 1 0 6H17M7 3v2m4-2v2m4-2v2"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5" width="17.6" height="16" rx="4"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="6" width="18.4" height="13" rx="4"/><path d="M16 12.5h3.2"/><path d="M6 6V5.2A2.2 2.2 0 0 1 8.2 3h7"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.4" r="3.9"/><path d="M4.6 20.2c1.4-3.5 4.1-5.2 7.4-5.2s6 1.7 7.4 5.2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2c-4.9 0-8.8 3.8-8.8 8.5 0 4.5 3.3 6.9 6.4 6.3 1.7-.3 1.6-2.1.6-3.1-.9-.9-.4-2.6 1-2.6h3.1c3.2 0 5.4-2.2 5.4-5 0-2.4-2.6-4.1-7.7-4.1Z"/><circle cx="8.1" cy="9.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="11.6" cy="7.1" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.4" cy="8.6" r="1.1" fill="currentColor" stroke="none"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.7"/><path d="M12 7.4V12l3.1 1.9"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15M9.5 7V5.4A1.4 1.4 0 0 1 10.9 4h2.2a1.4 1.4 0 0 1 1.4 1.4V7M6.5 7l.8 11.3A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.7L17.5 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5h4L20 8a2.6 2.6 0 0 0-3.7-3.7L4.8 15.8l-.3 3.7Z"/><path d="M14.8 5.6 18.7 9.5"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="9" width="16.8" height="11" rx="2.4"/><path d="M2.8 9h18.4v3H2.8zM12 9v11"/><path d="M12 9S10.8 4.4 8.4 4.4A2.2 2.2 0 0 0 8.4 9M12 9s1.2-4.6 3.6-4.6A2.2 2.2 0 0 1 15.6 9"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M8 12h8"/></svg>',
  utensils: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v7a2.2 2.2 0 0 0 4.4 0V3M9.2 12.2V21"/><path d="M16.6 3c-1.4 1.6-2 3.5-2 5.6 0 1.8.8 2.8 2 2.8s2-1 2-2.8c0-2.1-.6-4-2-5.6ZM16.6 11.4V21"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.6 9.4 17.5 19.6 6.6"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11M7.5 10.2 12 14.7l4.5-4.5M4.5 19.5h15"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5v-11M7.5 13.8 12 9.3l4.5 4.5M4.5 4.5h15"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.2 18.5h9.6a3.7 3.7 0 0 0 .4-7.4 5.2 5.2 0 0 0-9.9-1.4 3.9 3.9 0 0 0-.1 8.8Z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5.4v13.2L18.6 12 8 5.4Z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.4A8.4 8.4 0 0 1 9.6 4a8.6 8.6 0 1 0 10.4 10.4Z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5 17 7M7 17l-1.5 1.5"/></svg>',
  monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2.6"/><path d="M9 20h6M12 17v3"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 5.2c2.8-1 5.5-.7 7.5 1.2 2-1.9 4.7-2.2 7.5-1.2v13c-2.8-1-5.5-.7-7.5 1.2-2-1.9-4.7-2.2-7.5-1.2v-13Z"/><path d="M12 6.4v13"/></svg>',
};

/* ------------------------------------------------------------------ */
/* theme + toast                                                     */
/* ------------------------------------------------------------------ */

function systemDark() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme() {
  const theme = data.settings.theme || "system";
  const dark = theme === "dark" || (theme === "system" && systemDark());
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.accent = data.settings.accent || "bk";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#171719" : "#f6f5f2");
}

let toastTimer = null;

function toast(text, action = null) {
  const box = $("#toast");
  if (!box) return;
  box.innerHTML = '<span>' + esc(text) + '</span>' +
    (action ? '<button data-action="toast-act">' + esc(action.label) + '</button>' : "");
  box.classList.add("show");
  box._action = action || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.classList.remove("show");
    box._action = null;
  }, action ? 8000 : 2600);
}

/* ------------------------------------------------------------------ */
/* render: navigation + shifts                                       */
/* ------------------------------------------------------------------ */

function renderAll() {
  renderNav();
  renderShifts();
  renderReport();
  renderPay();
  renderProfile();
}

function renderNav() {
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === state.screen);
    if (btn.dataset.nav === state.screen) btn.setAttribute("aria-current","page");
    else btn.removeAttribute("aria-current");
  });
  document.querySelectorAll(".screen").forEach((s) => {
    s.classList.toggle("active", s.id === "screen-" + state.screen);
  });
}

function go(screen) {
  state.screen = screen;
  if (location.protocol !== "file:" && history.replaceState && ["shifts", "report", "pay", "profile"].includes(screen)) {
    history.replaceState(null, "", "#" + screen);
  }
  renderNav();
  window.scrollTo({ top: 0, behavior: "instant" });
}


function amount(value) {
  const num = moneyNum(value);
  return `<div class="hero-sum${num.length > 7 ? " long" : ""}">${num}<span class="unit">₽</span></div>`;
}

function periodHeader(title, action, today = false) {
  return `<div class="period"><h2>${title}</h2>
    ${today ? '<button class="today-btn" data-action="today">Сегодня</button>' : ""}
    <button class="arrow" data-action="${action}" data-dir="-1" aria-label="Предыдущий период">${ICON.left}</button>
    <button class="arrow" data-action="${action}" data-dir="1" aria-label="Следующий период">${ICON.right}</button>
  </div>`;
}

function renderShifts() {
  const root = $("#screen-shifts");
  if (!root) return;
  const month = monthOf(state.month);
  const st = monthStats(month);
  const date = state.selDate;
  const weekDay = WEEKDAYS_FULL[parseDay(date).getDay()];
  const shifts = st.count + " " + plural(st.count,"смена","смены","смен");
  const lunches = st.lunches + " " + plural(st.lunches,"обед","обеда","обедов");
  root.innerHTML = `
    <section class="earning">
      <div class="hero-label">Заработано за месяц</div>
      ${amount(st.pay)}
      <div class="metrics">
        <span>${ICON.calendar}${shifts}</span>
        <span>${ICON.clock}${hours(st.paidMins)}</span>
        <span>${ICON.utensils}${lunches}</span>
      </div>
    </section>
    <div class="workspace">
      <section class="card calendar">
        ${periodHeader(monthTitle(month), "month", true)}
        <div class="week">${WEEKDAYS.map(x=>`<div>${x}</div>`).join("")}</div>
        ${calendarHtml(state.month)}
        ${st.count || st.planned ? `<div class="legend">
          <span>Прошлая смена <b>${st.count?money(st.lastPay):"—"}</b></span>
          <span>По плану <b>${st.planned?money(st.planned):"—"}</b></span>
        </div>` : ""}
      </section>
      <div id="timer-slot"></div>
      <section class="card day-panel">
        <div class="date-heading"><h2>${dateTitle(date)}</h2><span>${weekDay}</span></div>
        ${dayContent(date)}
      </section>
    </div>`;
  renderTimerBar();
}

function calendarHtml(monthDate) {
  const first = startOfWeek(startOfMonth(monthDate));
  const end = addMonths(monthDate, 1);
  const days = Math.round((end-first)/86400000);
  const today = dayKey(new Date());
  let html = "";
  for(let i=0; i<Math.ceil(days/7)*7; i++) {
    const date = addDays(first,i);
    const key = dayKey(date);
    const out = date.getMonth() !== monthDate.getMonth();
    const st = shiftTotals(shiftsOn(key));
    const plans = plansOn(key);
    const classes = ["cal-cell", st.count && "has", plans.length && "planned", out && "out",
      key === today && "today", key === state.selDate && "selected"].filter(Boolean).join(" ");
    const paid = st.count ? st.paidMins : plans.reduce((sum,p)=>sum+calcShift(p.start,p.end,rateFor(key),key).paidMins,0);
    const detail = st.count ? money(st.pay) : "План";
    const info = st.count || plans.length;
    const label = dateTitleFull(key) + (info ? `, ${hours(paid)}, ${detail}` : "");
    html += `<button class="${classes}" data-action="day" data-date="${key}" aria-label="${label}" aria-pressed="${key===state.selDate}" ${key===today?'aria-current="date"':""}>
      <span class="d">${date.getDate()}</span>
      ${info ? `<span class="cal-time">${hoursTick(paid)}</span><span class="cal-sum${detail.length > 7?" wide":""}">${detail}</span>` : ""}
    </button>`;
  }
  return `<div class="cal" id="cal">${html}</div>`;
}

function shiftLine(s, history = false) {
  const time = `${s.start} – ${s.end}`;
  return `<button class="item" data-action="edit-shift" data-id="${esc(s.id)}">
    <span class="main"><b>${history ? dateTitleFull(s.date) : time}</b>
    <small>${history ? time + " · " : ""}${hours(s.paidMins)} · ${history ? (s.nightMins ? "ночью " + hours(s.nightMins) : "перерыв " + s.deductMins + " мин") : s.rate + " ₽/ч"}</small></span>
    <strong>${money(s.pay)}</strong>${ICON.right}</button>`;
}

function dayContent(key) {
  const list = shiftsOn(key);
  const plans = plansOn(key);
  const active = data.timer?.date === key && !plans.some(p => p.id === data.timer.planId) ? data.timer : null;
  const empty = !list.length && !plans.length && !active;
  return `${empty ? `<div class="day-off">${cup()}<p>Смен нет</p></div>` :
    `<div class="list">${active ? `<button class="item" data-action="timer-sheet"><span class="main"><b>${active.start} – ${active.end}</b><small>Таймер смены</small></span>${ICON.watch}</button>` : ""}${list.map(s=>shiftLine(s)).join("")}
    ${plans.map(p=>`<div class="item">
      <span class="main"><b>${p.start} – ${p.end}</b><small>План${p.name ? " · "+esc(p.name):""}</small></span>
      ${data.timer?.planId===p.id ? `<button class="btn sm" data-action="timer-sheet">Таймер</button>` :
        `<button class="btn sm" data-action="start-plan" data-id="${esc(p.id)}">${timerEndDate(p)<=new Date() ? "Учесть" : ICON.play+"Начать"}</button>
        ${removeButton("del-plan",p.id,"план")}`}</div>`).join("")}
    ${list.length ? row("Итого за день",money(shiftTotals(list).pay)):""}</div>`}
    <div class="day-actions">
      <button class="btn primary" data-action="add-shift" data-date="${key}">${ICON.plus}Добавить смену</button>
      <button class="btn" data-action="plan-sheet" data-date="${key}">${ICON.calendar}Запланировать</button>
    </div>`;
}

function cup() {
  return `<svg class="cup" viewBox="0 0 124 90" fill="none" aria-hidden="true">
  <ellipse cx="62" cy="82" rx="35" ry="3" fill="currentColor" opacity=".12"/>
  <g transform="rotate(10 62 45)">
  <path d="M37 24h50l-5 51q0 6-6 6H49q-6 0-6-6Z" fill="#ffead2"/>
  <path d="M77 26h10l-5 50q0 5-6 5H65q9-9 12-55" fill="#f3c79f"/>
  <path d="M39 41q17-4 30 3t16 3l-2 17q-13-1-21-5t-20-2Z" fill="#ff7738"/>
  <path d="M41 54q13-3 20 2t22 5l-.6 7q-13 0-24-5t-17-2Z" fill="#e84c20"/>
  <path d="M35 21q0-4 4-4l2-5q1-3 5-3h32q4 0 5 3l2 5q4 0 4 4v5H35Z" fill="#ad4321"/>
  <rect x="34" y="18" width="56" height="8" rx="3" fill="#f66b32"/>
  <path d="M42 13h28" stroke="#dc6231" stroke-width="2.5" stroke-linecap="round"/>
  </g><g stroke="#fa9953" stroke-width="2.6" stroke-linecap="round"><path d="M26 16v12m-6-6h12m66 23v10m-5-5h10M15 42l4 4m82-22-4 4"/></g>
  </svg>`;
}


function timerStartDate(t) {
  const base = parseDay(t.date);
  const [sh, sm] = String(t.start).split(":").map(Number);
  return new Date(base.getFullYear(), base.getMonth(), base.getDate(), sh || 0, sm || 0, 0, 0);
}

function timerProgress(t, now = new Date()) {
  const rate = Number(t.rate) || rateFor(t.date);
  const expected = calcShift(t.start, t.end, rate, t.date);
  const startAt = timerStartDate(t);
  const totalMins = expected.totalMins;
  const diffMins = Math.floor((now.getTime() - startAt.getTime()) / 60000);
  const notStarted = diffMins < 0;
  const elapsed = notStarted ? 0 : Math.min(totalMins, diffMins);
  let earned = 0;
  if (!notStarted && elapsed > 0) {
    const endTime = elapsed >= totalMins ? t.end : minutesToTime(t.start, elapsed);
    earned = calcShift(t.start, endTime, rate, t.date).pay;
  }
  const pct = totalMins > 0 ? Math.round((elapsed / totalMins) * 100) : 0;
  return { rate, expected, totalMins, elapsed, notStarted, earned, pct };
}


function timerBarHtml() {
  const t = data.timer;
  const p = t && timerProgress(t);
  const title = !t ? "Таймер смены" : (p.notStarted ? "Ожидает начала" : "Смена идёт");
  const subtitle = !t ? "Начать смену" : (p.notStarted ? dateTitle(t.date)+" в "+t.start : hoursShort(p.elapsed)+" · до "+t.end);
  return `<button class="timer-bar card" data-action="${t?"timer-sheet":"timer-new"}">
    <span class="watch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round">
      <circle cx="12" cy="14" r="8.1"/><path d="M10 2h4m-2 0v3M5.5 8L4 6.5m14.5 1.5L20 6.5M12 14l3.2-4"/></svg></span>
    <span class="main"><b id="timer-name">${title}</b><small id="timer-clock">${subtitle}</small></span>
    ${t?`<span class="timer-earn">${money(p.earned)}<small>из ${money(p.expected.pay)}</small></span>`:`<span class="play">${ICON.play}</span>`}
  </button>`;
}


function renderTimerBar() {
  const slot = $("#timer-slot");
  if (slot) slot.innerHTML = timerBarHtml();
}

/* ------------------------------------------------------------------ */
/* report periods */
function reportRange() {
  const r = state.report;
  const anchor = r.anchor instanceof Date ? r.anchor : startOfMonth(new Date());
  if (r.period === "week") {
    const start = startOfWeek(anchor);
    return { start, end: addDays(start, 7) };
  }
  if (r.period === "year") {
    const start = new Date(anchor.getFullYear(), 0, 1);
    return { start, end: new Date(anchor.getFullYear() + 1, 0, 1) };
  }
  if (r.period === "all") {
    const list = [...data.shifts].sort((a, b) => a.date.localeCompare(b.date));
    const start = list.length ? parseDay(list[0].date) : new Date(2020, 0, 1);
    const tomorrow = addDays(new Date(), 1);
    const lastEnd = list.length ? addDays(parseDay(list[list.length - 1].date), 1) : tomorrow;
    return { start, end: lastEnd > tomorrow ? lastEnd : tomorrow };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  return { start, end: new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1) };
}

function rangeShifts(start, end) {
  const a = dayKey(start);
  const b = dayKey(end);
  return data.shifts.filter((s) => s.date >= a && s.date < b);
}

function rangeLabel(start, end) {
  const p = state.report.period;
  if (p === "week") {
    const last = addDays(end, -1);
    return start.getDate() + " " + MONTHS_GEN[start.getMonth()].slice(0, 3) + " — " +
      last.getDate() + " " + MONTHS_GEN[last.getMonth()].slice(0, 3);
  }
  if (p === "year") return String(start.getFullYear()) + " год";
  if (p === "all") return "всё время";
  return monthTitle(monthOf(start));
}


function row(label,value,icon="") {
  return `<div class="row">${icon}<span class="lbl">${label}</span><b class="val">${value}</b></div>`;
}
function removeButton(action,id,title) {
  return `<button class="trash" aria-label="Удалить ${title}" data-action="${action}" data-id="${esc(id)}">${ICON.trash}</button>`;
}

function sectionHeader(title,action,options,active,attr) {
  return `<div class="section-header"><h1>${title}</h1>
    <div class="seg">${options.map(([key,label])=>`<button data-action="${action}" data-${attr}="${key}" aria-pressed="${key===active}" class="${key===active?"active":""}">${label}</button>`).join("")}</div></div>`;
}

function renderReport() {
  const {start,end} = reportRange();
  const list = rangeShifts(start,end).sort((a,b)=>(b.date+b.start).localeCompare(a.date+a.start));
  const stats = shiftTotals(list);
  const tabs = [["week","Неделя"],["month","Месяц"],["year","Год"],["all","Всё время"]];
  $("#screen-report").innerHTML = `${sectionHeader("Отчёт","report-period",tabs,state.report.period,"period")}
  <div class="columns">
    <section class="card">
      ${state.report.period === "all" ? "<h2>За всё время</h2>" : periodHeader(rangeLabel(start,end),"report-shift")}
      <div class="summary"><span class="hero-label">Заработано за смены</span>${amount(stats.pay)}</div>
      ${row("Смены",stats.count,ICON.calendar)}${row("Оплачено",hours(stats.paidMins),ICON.clock)}
      ${row("На работе",hours(stats.totalMins),ICON.watch)}${row("Перерывы",hours(stats.deduct),ICON.coffee)}
      ${row("Обеды",stats.lunches,ICON.utensils)}${row("Ночные часы",hours(stats.nightMins),ICON.moon)}
      ${row("Средняя смена",stats.count ? money(stats.pay/stats.count) : "—",ICON.wallet)}
    </section>
    <section class="card"><h2>История смен</h2>
      ${list.length ? list.map(s=>shiftLine(s,true)).join("") : '<div class="empty">В этом периоде смен нет</div>'}
    </section>
  </div>`;
}

function paymentDifference(diff) {
  const rubles = Math.round(diff);
  if (!rubles) return money(0);
  const sign = rubles > 0 ? "+" : "−";
  const color = rubles > 0 ? "plus" : "minus";
  return `<span class="${color}">${sign}${money(Math.abs(rubles))}</span>`;
}

function renderPay() {
  const month = state.pay.month;
  const st = monthStats(month);
  const history = state.pay.view === "history";
  const progress = st.earned>0 ? Math.round(st.received/st.earned*100) : 0;
  const payments = (history ? [...data.paydays] : paymentsOfMonth(month)).sort((a,b)=>b.date.localeCompare(a.date));
  const adjustments = data.adjustments.filter(a=>history || a.month===month).sort((a,b)=>b.month.localeCompare(a.month));
  const paymentList = payments.map(p=>`<div class="item"><div class="main"><b>${dateTitleFull(p.date)}</b>
    <small>${p.note ? esc(p.note)+" · " : ""}за ${monthTitle(p.month||p.date.slice(0,7)).toLowerCase()}</small></div>
    <strong class="plus">+${money(p.amount)}</strong>${removeButton("del-payment",p.id,"выплату")}</div>`).join("");
  const adjList = adjustments.map(a=>{
    const bonus = a.type==="bonus";
    return `<div class="item"><div class="main"><b>${bonus?"Премия":"Штраф"}</b><small>${a.note? esc(a.note)+" · " : ""}${monthTitle(a.month)}</small></div>
    <strong class="${bonus?"plus":"minus"}">${bonus?"+":"−"}${money(a.amount)}</strong>${removeButton("del-adjust",a.id,"запись")}</div>`;
  }).join("");
  $("#screen-pay").innerHTML = `${sectionHeader("Выплаты","pay-view",[["calc","Расчёт"],["history","История"]],state.pay.view,"view")}
    <div class="columns">
      ${history?"":`<section class="card">
        ${periodHeader(monthTitle(month),"pay-month")}
        <div class="summary"><div class="hero-label">Итого за месяц</div>${amount(st.earned)}</div>
        ${row("За смены",money(st.pay),ICON.calendar)}${row("Премия",st.bonus?"+"+money(st.bonus):"—",ICON.gift)}
        ${row("Штраф",st.fine?"−"+money(st.fine):"—",ICON.minus)}
        <div class="total">${row("Получено",money(st.received))}${row("Разница",paymentDifference(st.diff))}</div>
        ${st.earned>0?`<div class="bar"><i style="width:${Math.min(100,progress)}%"></i></div><small>Получено ${progress}% от начисленного</small>`:""}
      </section>`}
      <section class="card"><h2>${history?"История выплат":"Выплаты за месяц"}</h2>
        ${paymentList||'<div class="empty">Выплат ещё нет</div>'}
        <button class="btn primary block" data-action="payment-sheet">${ICON.plus}Добавить выплату</button>
      </section>
      <section class="card"><h2>Премии и штрафы</h2>
        ${adjList||'<div class="empty">Премий и штрафов нет</div>'}
        <button class="btn block" data-action="adjust-sheet">${ICON.plus}Премия или штраф</button>
      </section>
    </div>`;
}

function setting(icon,action,label,value="") {
  return `<button class="row click" data-action="${action}"><span class="ico">${icon}</span>
    <span class="lbl">${label}</span><span class="val">${value}</span>${ICON.right}</button>`;
}

function renderProfile() {
  const user = state.cloudUser;
  const settings = data.settings;
  const name = settings.name || user?.displayName || "Гость";
  const night = settings.night;
  const theme = {light:"Светлая",dark:"Тёмная",system:"Системная"}[settings.theme];
  const totals = shiftTotals(data.shifts);
  $("#screen-profile").innerHTML = `<div class="section-header"><h1>Профиль</h1></div>
    <div class="columns">
      <section class="card">
        <button class="identity" data-action="name-sheet" aria-label="Изменить имя">
          <span class="portrait">${name==="Гость" ? ICON.user : esc(name[0].toUpperCase())}</span>
          <span class="main"><b>${esc(name)}</b><small>${esc(user?.email || "Данные в этом браузере")}</small></span>${ICON.edit}
        </button>
        ${setting(ICON.wallet,"rate-sheet","Ставка",currentRate()+" ₽/ч")}
        ${setting(ICON.moon,"night-sheet","Ночные часы",night.enabled ? "+"+Number(night.percent)+"%" : "Выкл.")}
        ${setting(ICON.palette,"palette-sheet","Оформление",theme)}
      </section>
      <section class="card"><h2>Данные</h2>
        ${setting(ICON.download,"backup-sheet","Резервная копия")}
        ${setting(ICON.cloud,"cloud-sheet","Облако и Google",user ? "Подключено" : "Выкл.")}
        <a class="row click" href="old.html"><span class="ico">${ICON.book}</span><span class="lbl">Старая версия</span>${ICON.right}</a>
      </section>
      <section class="card"><h2>За всё время</h2>
        ${row("Смены",totals.count)}${row("Оплачено",hours(totals.paidMins))}
        ${row("Заработано",money(totals.pay))}${row("Выплаты",data.paydays.length)}
      </section>
    </div>`;
}


let returnFocus;
function openSheet(inner) {
  if (!$("#toast")._action) $("#toast").classList.remove("show");
  const sheet = $("#sheet");
  const backdrop = $("#backdrop");
  if (!sheet.classList.contains("open")) returnFocus = document.activeElement;
  const app = $(".app");
  if (app) app.inert = true;
  sheet.innerHTML = '<div class="sheet-grip"></div>' + inner;
  sheet.classList.add("open");
  sheet.setAttribute("aria-hidden", "false");
  if (backdrop) {
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
  }
  document.body.style.overflow = "hidden";
  sheet.focus({preventScroll:true});
  sheet.scrollTop = 0;
  const first = sheet.querySelector("input:not([type=hidden]), select, textarea");
  if (first && window.innerWidth > 940) {
    setTimeout(() => first.focus({ preventScroll: true }), 120);
  }
}

function closeSheet() {
  const sheet = $("#sheet");
  const backdrop = $("#backdrop");
  const app = $(".app");
  if (app) app.inert = false;
  if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  if (sheet?.contains?.(document.activeElement)) document.activeElement.blur();
  returnFocus = null;
  if (sheet) {
    sheet.classList.remove("open");
    sheet.setAttribute("aria-hidden", "true");
  }
  if (backdrop) {
    backdrop.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
  }
  document.body.style.overflow = "";
}

function sheetHead(title) {
  return '<div class="sheet-head"><h2 id="dialog-title">' + esc(title) + '</h2>' +
    '<button class="close" data-action="close-sheet" aria-label="Закрыть">' + ICON.x + '</button></div>' +
    '<div class="sheet-body">';
}

const SHEET_END = "</div>";

/* ---------- palette ---------- */

function paletteSheet() {
  const theme = data.settings.theme || "system";
  const accent = data.settings.accent || "bk";
  const themes = [["light", "Светлая", ICON.sun], ["dark", "Тёмная", ICON.moon], ["system", "Система", ICON.monitor]];
  const accents = [
    ["bk", "#ec7526", "Фирменный BK"], ["red", "#d9483f", "Красный"],
    ["yellow", "#c99015", "Жёлтый"], ["green", "#2f9463", "Зелёный"],
    ["blue", "#3a74cf", "Синий"], ["purple", "#7d5bd0", "Фиолетовый"],
  ];
  openSheet(sheetHead("Оформление") +
    '<div class="field"><span>Тема</span><div class="seg" style="margin-top:2px">' +
    themes.map((t) => '<button data-action="set-theme" data-theme="' + t[0] + '" class="' + (theme === t[0] ? "active" : "") + '">' + t[1] + '</button>').join("") +
    '</div></div>' +
    '<div class="field"><span>Цветовой акцент</span><div class="rows" style="margin-top:2px">' +
    accents.map((a) => '<button class="row click" style="text-align:left" data-action="set-accent" data-accent="' + a[0] + '">' +
      '<span style="width:22px;height:22px;border-radius:50%;background:' + a[1] + ';box-shadow:inset 0 0 0 2px rgba(255,255,255,.35)"></span>' +
      '<span class="lbl" style="color:inherit">' + a[2] + '</span>' +
      (accent === a[0] ? '<span class="val" style="color:var(--accent)">' + ICON.check + '</span>' : "") + '</button>').join("") +
    '</div></div>' +
    SHEET_END);
}

/* ---------- shift form ---------- */

function shiftSheet(dateKeyValue, shift) {
  const date = shift ? shift.date : (dateKeyValue || state.selDate);
  const start = shift ? shift.start : "09:00";
  const end = shift ? shift.end : "18:00";
  openSheet(sheetHead(shift ? "Изменить смену" : "Новая смена") +
    '<form data-form="shift" data-id="' + (shift ? esc(shift.id) : "") + '" class="sheet-body">' +
    '<label class="field"><span>Дата</span><input type="date" name="date" id="sf-date" value="' + date + '" required></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Начало</span><input type="time" name="start" id="sf-start" value="' + start + '" required></label>' +
    '<label class="field"><span>Конец</span><input type="time" name="end" id="sf-end" value="' + end + '" required></label>' +
    '</div>' +
    '<div class="preview" id="sf-preview"></div>' +
    '<details class="hint"><summary>Как учитываются перерывы?</summary>От 2 ч 15 мин вычитается 15 минут, от 4 ч 30 мин — 30 минут и один обед. От 10 ч 30 мин вычитается 30 минут и учитываются два обеда.</details>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' ' + (shift ? "Сохранить изменения" : "Добавить смену") + '</button>' +
    (shift ? '<button class="btn danger block" type="button" data-action="del-shift" data-id="' + esc(shift.id) + '">' + ICON.trash + ' Удалить смену</button>' : "") +
    '</form>' + SHEET_END);
  updateShiftPreview();
}

function updateShiftPreview() {
  const form = document.querySelector('[data-form="shift"]');
  const box = $("#sf-preview");
  if (!form || !box) return;
  const date = form.date.value;
  const start = form.start.value;
  const end = form.end.value;
  if (!date || !start || !end) {
    box.innerHTML = "";
    return;
  }
  const original = shiftById(form.dataset.id);
  const rate = original?.date === date ? original.rate : rateFor(date);
  const c = calcShift(start, end, rate, date);
  box.innerHTML =
    '<div><div class="k">На работе</div><div class="v">' + hours(c.totalMins) + '</div></div>' +
    '<div><div class="k">Перерыв</div><div class="v">' + c.deductMins + ' мин</div></div>' +
    '<div><div class="k">Оплачено</div><div class="v">' + hours(c.paidMins) + '</div></div>' +
    '<div><div class="k">Обеды</div><div class="v">' + c.lunches + ' ' + plural(c.lunches, "обед", "обеда", "обедов") + '</div></div>' +
    (c.nightMins ? '<div><div class="k">Ночные часы</div><div class="v">' + hours(c.nightMins) + ' · +' + money(c.nightPay) + '</div></div>' : "") +
    '<div><div class="k">Ставка</div><div class="v">' + rate + ' ₽/ч</div></div>' +
    '<div><div class="k">Итого</div><div class="v" style="color:var(--accent)">' + money(c.pay) + '</div></div>';
}

function saveShift(form) {
  const id = form.dataset.id;
  const date = form.date.value;
  const start = form.start.value;
  const end = form.end.value;
  if (!date || !start || !end) return;
  if (start === end) {
    toast("Начало и конец совпадают — проверь время");
    return;
  }
  const original = shiftById(id);
  if (!id && data.timer?.date === date && data.timer.start === start && data.timer.end === end) {
    toast("Для этой смены уже запущен таймер");
    return;
  }
  const rate = original?.date === date ? original.rate : rateFor(date);
  const calc = calcShift(start, end, rate, date);
  if (id) {
    const idx = data.shifts.findIndex((s) => s.id === id);
    if (idx >= 0) data.shifts[idx] = { ...data.shifts[idx], date, start, end, rate, ...calc };
  } else {
    data.shifts.push({ id: uid(), date, start, end, rate, ...calc });
  }
  data.plans = data.plans.filter((p) => !(p.date === date && p.start === start && p.end === end));
  sortShifts();
  state.selDate = date;
  state.month = startOfMonth(parseDay(date));
  saveAll();
  closeSheet();
  renderAll();
  toast(id ? "Смена обновлена" : "Смена добавлена");
}

/* ---------- day ---------- */

function daySheet(key) {
  openSheet(sheetHead(dateTitleFull(key)) + dayContent(key) + SHEET_END);
}

/* ---------- timer ---------- */

function timerNewSheet() {
  const now = new Date();
  const start = pad(now.getHours()) + ":" + pad(now.getMinutes());
  const endDate = new Date(now.getTime() + 8 * 3600 * 1000);
  const end = pad(endDate.getHours()) + ":" + pad(endDate.getMinutes());
  openSheet(sheetHead("Начать смену") +
    '<form data-form="timer" class="sheet-body">' +
    '<label class="field"><span>Дата</span><input type="date" name="date" value="' + dayKey(now) + '" required></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Начало</span><input type="time" name="start" value="' + start + '" required></label>' +
    '<label class="field"><span>Конец по графику</span><input type="time" name="end" value="' + end + '" required></label>' +
    '</div>' +
    '<div class="hint">Смена завершится автоматически в указанное время. Если уйдёшь раньше — нажми «Завершить досрочно» в карточке таймера.</div>' +
    '<button class="btn primary block" type="submit">' + ICON.play + ' Запустить таймер</button>' +
    '</form>' + SHEET_END);
}

function timerSheet() {
  const t = data.timer;
  if (!t) return;
  const p = timerProgress(t);
  const c = p.expected;
  const statusText = p.notStarted ? "Смена начнётся в " + t.start : "Прошло " + hoursShort(p.elapsed) + " · из " + money(c.pay);
  openSheet(sheetHead(p.notStarted ? "Ожидает начала" : "Смена идёт") +
    '<div data-sheet-kind="timer">' +
    '<div style="text-align:center;padding:6px 0 14px">' +
    '<div class="hero-label">Заработано сейчас</div>' +
    '<div class="hero-sum" id="timer-sheet-earned" style="font-size:40px">' + moneyNum(p.earned) + '<span class="unit">₽</span></div>' +
    '<div class="hint" id="timer-sheet-status" style="margin-top:6px">' + statusText + '</div>' +
    '</div>' +
    '<div class="bar"><i id="timer-sheet-bar" style="width:' + p.pct + '%"></i></div>' +
    '<div class="rows" style="margin-top:8px">' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Начало</span><span class="val">' + t.start + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Конец по графику</span><span class="val">' + t.end + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.wallet + '</span><span class="lbl">Ставка</span><span class="val">' + p.rate + ' ₽/ч</span></div>' +
    '<div class="row"><span class="ico">' + ICON.utensils + '</span><span class="lbl">Обеды</span><span class="val">' + c.lunches + '</span></div>' +
    '</div>' +
    '<button class="btn primary block" style="margin-top:12px" data-action="timer-finish">' + ICON.stop + ' Завершить досрочно</button>' +
    '<button class="btn ghost block" style="margin-top:8px" data-action="timer-cancel">Отменить таймер</button>' +
    '</div>' +
    SHEET_END);
}

function startTimer({ date, start, end, planId }) {
  if (data.timer) {
    toast("Таймер уже запущен");
    return;
  }
  if (!date || !start || !end || start === end) {
    toast("Начало и конец совпадают — проверь время");
    return;
  }
  data.timer = { id: uid(), date, start, end, rate: rateFor(date), planId: planId || null, createdAt: new Date().toISOString() };
  saveAll();
  closeSheet();
  renderAll();
  toast("Таймер запущен · завершится в " + end);
}

function timerEndDate(t) {
  const startAt = timerStartDate(t);
  return new Date(startAt.getTime() + durationMins(t.start, t.end) * 60000);
}

function finishTimer(endTime, auto) {
  const t = data.timer;
  if (!t) return;
  const end = endTime || t.end;
  const stored = read(KEY.timer, null);
  if (t.id && !storageError && stored?.id !== t.id) {
    loadAll();
    closeSheet();
    renderAll();
    return;
  }
  const rate = Number(t.rate) || rateFor(t.date);
  const calc = calcShift(t.start, end, rate, t.date);
  data.shifts.push({ id: t.id || uid(), date: t.date, start: t.start, end, rate, ...calc });
  data.plans = data.plans.filter((p) => p.id !== t.planId);
  data.timer = null;
  sortShifts();
  state.selDate = t.date;
  state.month = startOfMonth(parseDay(t.date));
  saveAll();
  if (!auto || $("#sheet").querySelector('[data-sheet-kind="timer"]')) closeSheet();
  renderAll();
  toast(auto ? "Смена завершена автоматически · " + money(calc.pay) : "Смена сохранена · " + money(calc.pay));
}

/* ---------- rates ---------- */

function rateSheet() {
  const list = [...data.rates].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  openSheet(sheetHead("Ставка") +
    '<form data-form="rate" class="sheet-body">' +
    '<div class="grid-2">' +
    '<label class="field"><span>Ставка, ₽/ч</span><input type="number" name="rate" min="1" step="1" value="' + currentRate() + '" required></label>' +
    '<label class="field"><span>С какой даты</span><input type="date" name="date" value="' + dayKey(new Date()) + '" required></label>' +
    '</div>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Сохранить ставку</button>' +
    '</form>' +
    '<div class="card-title" style="margin-top:6px">История</div>' +
    '<div class="list">' + list.map((r) => '<div class="item"><div class="main"><div class="t1">' + Number(r.rate) + ' ₽/ч</div>' +
      '<div class="t2">с ' + dateTitleFull(r.date) + '</div></div>' +
      (data.rates.length > 1 ? '<button class="trash" aria-label="Удалить ставку" data-action="del-rate" data-date="' + esc(r.date) + '">' + ICON.trash + '</button>' : '') +
      '</div>').join("") + '</div>' +
    '<div class="hint">Смены уже посчитаны по ставке, которая действовала на их дату. Новая ставка применится к новым сменам.</div>' +
    SHEET_END);
}

function nightSheet() {
  const n = data.settings.night;
  openSheet(sheetHead("Ночные часы") +
    '<form data-form="night" class="sheet-body">' +
    '<div class="row"><span class="lbl">Учитывать надбавку</span><button type="button" class="switch ' + (n.enabled ? "on" : "") + '" data-action="toggle-night" role="switch" aria-label="Учитывать надбавку" aria-checked="' + !!n.enabled + '" id="night-switch"></button></div>' +
    '<input type="hidden" name="enabled" id="night-enabled" value="' + (n.enabled ? "1" : "") + '">' +
    '<div class="grid-3">' +
    '<label class="field"><span>С</span><input type="time" name="from" value="' + n.from + '"></label>' +
    '<label class="field"><span>До</span><input type="time" name="to" value="' + n.to + '"></label>' +
    '<label class="field"><span>Надбавка, %</span><input type="number" name="percent" min="0" max="200" step="1" value="' + n.percent + '"></label>' +
    '</div>' +
    '<label class="field"><span>Действует с</span><input type="date" name="fromDate" value="' + (n.fromDate || "") + '"><span class="hint">Пусто — для всех смен</span></label>' +
    '<div class="hint">Надбавка считается только за часы, попавшие в ночной интервал. Смены до даты начала остаются без изменения.</div>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Сохранить</button>' +
    '</form>' + SHEET_END);
}

function backupSheet() {
  openSheet(sheetHead("Резервная копия") +
    '<div class="btn-row">' +
    '<button class="btn primary" style="flex:1" data-action="export-file">' + ICON.download + ' Скачать файл</button>' +
    '<button class="btn" data-action="export-copy">Копировать</button>' +
    '</div>' +
    '<div class="hint">Файл содержит смены, ставки, выплаты, премии, планы и настройки. Подходит для переноса на другое устройство.</div>' +
    '<div class="card-title" style="margin-top:6px">Восстановить</div>' +
    '<label class="field"><span>Вставить JSON</span><textarea id="import-text" placeholder="{ ... }"></textarea></label>' +
    '<label class="field"><span>Или выбрать файл</span><input type="file" id="import-file" accept="application/json,.json"></label>' +
    '<button class="btn block" data-action="import-run">' + ICON.upload + ' Импортировать</button>' +
    '<div class="hint">Импорт заменяет текущие данные. Перед импортом лучше скачать копию.</div>' +
    SHEET_END);
}

/* ---------- cloud ---------- */

function cloudSheet() {
  if (location.protocol === "file:") {
    openSheet(sheetHead("Облако и Google") + '<div class="hint">В автономном файле данные остаются в браузере. Вход через Google требует веб-версии и настройки Firebase.</div><button class="btn" data-action="backup-sheet">Резервная копия</button>' + SHEET_END);
    return;
  }
  const cfg = cloud.getConfig();
  const user = state.cloudUser;
  if (!cfg) {
    openSheet(sheetHead("Облако и Google") +
      '<div class="hint">Сейчас работает гостевой режим: смены хранятся в этом браузере. Чтобы включить синхронизацию, вставь конфигурацию веб-приложения Firebase.</div>' +
      '<label class="field"><span>firebaseConfig</span><textarea id="cloud-config" placeholder=\'{ "apiKey": "...", "authDomain": "...", "projectId": "...", ... }\'></textarea></label>' +
      '<button class="btn primary block" data-action="cloud-save-config">' + ICON.cloud + ' Сохранить конфигурацию</button>' +
      '<div class="hint">1. console.firebase.google.com → создать проект.<br>2. Authentication → включить Google.<br>3. Firestore Database → создать базу.<br>4. Project settings → Your apps → Web app → скопировать конфигурацию.<br>5. Добавить домен сайта в Authentication → Authorized domains.</div>' +
      SHEET_END);
    return;
  }
  openSheet(sheetHead("Облако и Google") +
    (user
      ? '<div class="row"><span class="ico">' + ICON.user + '</span><span class="lbl">' + esc(user.email || user.displayName || "Google") + '</span><span class="pill green">подключено</span></div>' +
        '<div class="btn-row"><button class="btn primary" style="flex:1" data-action="cloud-pull">' + ICON.download + ' Из облака</button>' +
        '<button class="btn" style="flex:1" data-action="cloud-push">' + ICON.upload + ' В облако</button></div>' +
        '<div class="hint">Изменения сохраняются в облако автоматически. «Из облака» заменит данные на этом устройстве, «В облако» — данные в облаке.</div>' +
        '<button class="btn ghost danger block" data-action="cloud-signout">Выйти</button>'
      : '<div class="hint">Конфигурация Firebase сохранена. Войди через Google — данные будут синхронизироваться между устройствами.</div>' +
        '<button class="btn primary block" data-action="cloud-signin">Войти через Google</button>' +
        '<button class="btn ghost block" data-action="cloud-reset">Изменить конфигурацию</button>') +
    SHEET_END);
}

/* ---------- adjustment + payment ---------- */

function adjustmentSheet() {
  const mk = state.pay.month;
  openSheet(sheetHead("Премия или штраф") +
    '<form data-form="adjust" class="sheet-body">' +
    '<div class="seg"><button type="button" data-action="adjust-type" data-type="bonus" class="active" id="adj-bonus">Премия</button>' +
    '<button type="button" data-action="adjust-type" data-type="fine" id="adj-fine">Штраф</button></div>' +
    '<input type="hidden" name="type" id="adj-type" value="bonus">' +
    '<label class="field"><span>Сумма, ₽</span><input type="number" name="amount" min="1" step="1" required placeholder="2000"></label>' +
    '<label class="field"><span>За какой месяц</span><select name="month">' + monthOptions(mk) + '</select></label>' +
    '<label class="field"><span>Комментарий</span><input type="text" name="note" maxlength="60" placeholder="необязательно"></label>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Сохранить</button>' +
    '</form>' + SHEET_END);
}

function paymentSheet() {
  openSheet(sheetHead("Выплата") +
    '<form data-form="payment" class="sheet-body">' +
    '<label class="field"><span>Сумма, ₽</span><input type="number" name="amount" min="1" step="1" required placeholder="20000"></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Дата поступления</span><input type="date" name="date" value="' + dayKey(new Date()) + '" required></label>' +
    '<label class="field"><span>За какой месяц</span><select name="month">' + monthOptions(state.pay.month) + '</select></label>' +
    '</div>' +
    '<label class="field"><span>Комментарий</span><input type="text" name="note" maxlength="60" placeholder="аванс, зарплата…"></label>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Добавить выплату</button>' +
    '</form>' + SHEET_END);
}

function monthOptions(selected) {
  const set = new Set();
  const now = new Date();
  for (let i = -12; i < 12; i += 1) set.add(monthOf(addMonths(now, i)));
  if (selected) set.add(selected);
  return [...set].sort().map((mk) =>
    '<option value="' + mk + '"' + (mk === selected ? " selected" : "") + '>' + monthTitle(mk) + '</option>').join("");
}

/* ---------- name / plan ---------- */

function nameSheet() {
  openSheet(sheetHead("Профиль") +
    '<form data-form="name" class="sheet-body">' +
    '<label class="field"><span>Как тебя зовут</span><input type="text" name="name" maxlength="40" value="' + esc(data.settings.name) + '" placeholder="Андрей"></label>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Сохранить</button>' +
    '</form>' + SHEET_END);
}

function planSheet(key) {
  openSheet(sheetHead("Запланировать смену") +
    '<form data-form="plan" class="sheet-body">' +
    '<label class="field"><span>Дата</span><input type="date" name="date" value="' + key + '" required></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Начало</span><input type="time" name="start" value="09:00" required></label>' +
    '<label class="field"><span>Конец</span><input type="time" name="end" value="18:00" required></label>' +
    '</div>' +
    '<label class="field"><span>Название</span><input type="text" name="name" maxlength="30" placeholder="необязательно"></label>' +
    '<div class="hint">План не входит в заработок. Его можно запустить таймером в день смены или превратить в отработанную смену.</div>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Запланировать</button>' +
    '</form>' + SHEET_END);
}

/* ------------------------------------------------------------------ */
/* actions                                                           */
/* ------------------------------------------------------------------ */

function undoableShift(shift, index) {
  state.undo = { type: "shift", shift, index };
  toast("Смена удалена", {
    label: "Вернуть",
    run: () => {
      data.shifts.splice(Math.min(index, data.shifts.length), 0, shift);
      sortShifts();
      saveAll();
      renderAll();
      toast("Смена восстановлена");
    },
  });
}

function handleClick(event) {
  const navBtn = event.target.closest("[data-nav]");
  if (navBtn) {
    go(navBtn.dataset.nav);
    return;
  }
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case "close-sheet":
      closeSheet();
      break;
    case "toast-act": {
      const box = $("#toast");
      const fn = box && box._action && box._action.run;
      box.classList.remove("show");
      box._action = null;
      if (fn) fn();
      break;
    }
    case "today":
      state.month = startOfMonth(new Date());
      state.selDate = dayKey(new Date());
      renderShifts();
      if (window.innerWidth < 850) daySheet(state.selDate);
      break;
    case "month": {
      const dir = Number(target.dataset.dir) || 0;
      state.month = addMonths(state.month, dir);
      state.selDate = dir > 0
        ? dayKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1))
        : dayKey(new Date(state.month.getFullYear(), state.month.getMonth() + 1, 0));
      renderShifts();
      break;
    }
    case "day": {
      const key = target.dataset.date;
      state.selDate = key;
      state.month = startOfMonth(parseDay(key));
      renderShifts();
      if (window.innerWidth < 850) daySheet(key);
      break;
    }
    case "add-shift":
      shiftSheet(target.dataset.date || (state.screen === "shifts" ? state.selDate : dayKey(new Date())), null);
      break;
    case "edit-shift": {
      const shift = shiftById(target.dataset.id);
      if (shift) shiftSheet(shift.date, shift);
      break;
    }
    case "del-shift": {
      const id = target.dataset.id;
      const idx = data.shifts.findIndex((s) => s.id === id);
      if (idx < 0) break;
      const [removed] = data.shifts.splice(idx, 1);
      saveAll();
      closeSheet();
      renderAll();
      undoableShift(removed, idx);
      break;
    }
    case "start-plan": {
      const plan = data.plans.find((p) => p.id === target.dataset.id);
      if (!plan) break;
      if (timerEndDate(plan) <= new Date()) {
        shiftSheet(plan.date,null);
        $("#sf-start").value = plan.start;
        $("#sf-end").value = plan.end;
        updateShiftPreview();
        break;
      }
      startTimer({ date: plan.date, start: plan.start, end: plan.end, planId: plan.id });
      break;
    }
    case "del-plan": {
      data.plans = data.plans.filter((p) => p.id !== target.dataset.id);
      saveAll();
      closeSheet();
      renderAll();
      toast("План удалён");
      break;
    }
    case "plan-sheet":
      planSheet(target.dataset.date || state.selDate);
      break;
    case "timer-new":
      timerNewSheet();
      break;
    case "timer-sheet":
      timerSheet();
      break;
    case "timer-finish": {
      const t = data.timer;
      if (!t) break;
      const p = timerProgress(t);
      if (p.notStarted || p.elapsed < 1) {
        toast(p.notStarted ? "Смена ещё не началась" : "Прошло меньше минуты");
        break;
      }
      const endTime = p.elapsed >= p.totalMins ? t.end : minutesToTime(t.start, p.elapsed);
      finishTimer(endTime, false);
      break;
    }
    case "timer-cancel":
      data.timer = null;
      saveAll();
      closeSheet();
      renderAll();
      toast("Таймер отменён");
      break;
    case "palette-sheet":
    case "open-palette":
      paletteSheet();
      break;
    case "set-theme":
      data.settings.theme = target.dataset.theme;
      applyTheme();
      saveAll();
      paletteSheet();
      renderAll();
      break;
    case "set-accent":
      data.settings.accent = target.dataset.accent;
      applyTheme();
      saveAll();
      paletteSheet();
      renderAll();
      break;
    case "rate-sheet":
      rateSheet();
      break;
    case "night-sheet":
      nightSheet();
      break;
    case "toggle-night":
      target.classList.toggle("on");
      target.setAttribute("aria-checked",target.classList.contains("on"));
      $("#night-enabled").value = target.classList.contains("on") ? "1" : "";
      break;
    case "backup-sheet":
      backupSheet();
      break;
    case "export-file": {
      const blob = new Blob([JSON.stringify(exportPayload(), null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "bk-shift-" + dayKey(new Date()) + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      toast("Файл резервной копии скачан");
      break;
    }
    case "export-copy": {
      const text = JSON.stringify(exportPayload(), null, 2);
      copyText(text).then(() => toast("Данные скопированы")).catch(() => toast("Не удалось скопировать"));
      break;
    }
    case "import-run": {
      const area = $("#import-text");
      const raw = area ? area.value.trim() : "";
      if (!raw) {
        toast("Вставь JSON или выбери файл");
        break;
      }
      try {
        const payload = JSON.parse(raw);
        if ((data.timer || data.shifts.length || data.paydays.length || data.plans.length || data.adjustments.length) &&
          !confirm("Импорт заменит данные. Продолжить?")) break;
        importPayload(payload);
        closeSheet();
        renderAll();
        toast("Данные импортированы");
      } catch (err) {
        toast("Ошибка импорта: " + err.message);
      }
      break;
    }
    case "cloud-sheet":
      cloudSheet();
      break;
    case "cloud-save-config": {
      const area = $("#cloud-config");
      if (!area) break;
      try {
        cloud.setConfig(area.value);
        cloudSheet();
        toast("Конфигурация сохранена");
      } catch (err) {
        toast("Проверь конфигурацию: " + err.message);
      }
      break;
    }
    case "cloud-signin":
      cloud.signIn()
        .then((u) => {
          state.cloudUser = u;
          renderProfile();
          if ($("#sheet").classList.contains("open")) cloudSheet();
          toast("Вход выполнен");
        })
        .catch((err) => toast(err.message || "Не удалось войти"));
      break;
    case "cloud-signout":
      cloud.signOut().then(() => {
        state.cloudUser = null;
        renderProfile();
        closeSheet();
        toast("Вы вышли из аккаунта");
      });
      break;
    case "cloud-pull":
      if (!confirm("Заменить данные этого браузера копией из облака?")) break;
      cloud.pull()
        .then((payload) => {
          if (!payload) {
            toast("В облаке пока нет данных");
            return;
          }
          importPayload(payload);
          renderAll();
          toast("Данные загружены из облака");
        })
        .catch((err) => toast(err.message || "Ошибка синхронизации"));
      break;
    case "cloud-push":
      if (!confirm("Заменить данные в облаке текущей копией?")) break;
      cloud.push(exportPayload())
        .then(() => toast("Данные отправлены в облако"))
        .catch((err) => toast(err.message || "Ошибка синхронизации"));
      break;
    case "cloud-reset":
      cloud.clearConfig();
      cloudSheet();
      break;
    case "name-sheet":
      nameSheet();
      break;
    case "adjust-sheet":
      adjustmentSheet();
      break;
    case "adjust-type":
      $("#adj-type").value = target.dataset.type;
      $("#adj-bonus").classList.toggle("active", target.dataset.type === "bonus");
      $("#adj-fine").classList.toggle("active", target.dataset.type === "fine");
      break;
    case "payment-sheet":
      paymentSheet();
      break;
    case "del-payment": {
      const id = target.dataset.id;
      const idx = data.paydays.findIndex((p) => p.id === id);
      if (idx < 0) break;
      const [removed] = data.paydays.splice(idx, 1);
      saveAll();
      renderAll();
      toast("Выплата удалена", {
        label: "Вернуть",
        run: () => {
          data.paydays.splice(idx, 0, removed);
          saveAll();
          renderAll();
        },
      });
      break;
    }
    case "del-adjust": {
      const id = target.dataset.id;
      const idx = data.adjustments.findIndex((a) => a.id === id);
      if (idx < 0) break;
      const [removed] = data.adjustments.splice(idx, 1);
      saveAll();
      renderAll();
      toast("Запись удалена", {
        label: "Вернуть",
        run: () => {
          data.adjustments.splice(Math.min(idx, data.adjustments.length), 0, removed);
          saveAll();
          renderAll();
        },
      });
      break;
    }
    case "del-rate": {
      if (data.rates.length <= 1) {
        toast("Последнюю ставку удалить нельзя");
        break;
      }
      data.rates = data.rates.filter((r) => String(r.date) !== String(target.dataset.date));
      saveAll();
      rateSheet();
      renderAll();
      break;
    }
    case "report-period":
      state.report.period = target.dataset.period;
      state.report.anchor = new Date();
      renderReport();
      break;
    case "report-shift": {
      const dir = Number(target.dataset.dir) || 0;
      const a = state.report.anchor instanceof Date ? state.report.anchor : new Date();
      if (state.report.period === "week") state.report.anchor = addDays(a, dir * 7);
      else if (state.report.period === "year") state.report.anchor = new Date(a.getFullYear() + dir, 0, 1);
      else if (state.report.period === "month") state.report.anchor = addMonths(a, dir);
      renderReport();
      break;
    }
    case "pay-month": {
      const dir = Number(target.dataset.dir) || 0;
      const [y, m] = state.pay.month.split("-").map(Number);
      const d = new Date(y, m - 1 + dir, 1);
      state.pay.month = monthOf(d);
      renderPay();
      break;
    }
    case "pay-view":
      state.pay.view = target.dataset.view;
      renderPay();
      break;
    default:
      break;
  }
}

function minutesToTime(start, addMins) {
  const [h, m] = String(start).split(":").map(Number);
  const total = (h * 60 + m + addMins) % 1440;
  return pad(Math.floor(total / 60)) + ":" + pad(total % 60);
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      resolve();
    } catch (err) {
      reject(err);
    }
    ta.remove();
  });
}

/* ------------------------------------------------------------------ */
/* forms                                                             */
/* ------------------------------------------------------------------ */

function handleSubmit(event) {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  const kind = form.dataset.form;

  if (kind === "shift") return saveShift(form);

  if (kind === "timer") {
    if (form.start.value === form.end.value) {
      toast("Начало и конец совпадают — проверь время");
      return;
    }
    if (timerEndDate({date:form.date.value,start:form.start.value,end:form.end.value}) <= new Date()) {
      toast("Эта смена уже закончилась. Добавь её вручную");
      return;
    }
    startTimer({ date: form.date.value, start: form.start.value, end: form.end.value, planId: null });
    return;
  }

  if (kind === "rate") {
    const rate = Number(form.rate.value);
    const date = form.date.value;
    if (!rate || !date) return;
    data.rates = data.rates.filter((r) => String(r.date) !== String(date));
    data.rates.push({ date, rate });
    data.rates.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    write(KEY.rates, data.rates);
    recalcAll();
    rateSheet();
    renderAll();
    toast("Ставка сохранена");
    return;
  }

  if (kind === "night") {
    if ($("#night-enabled").value && form.from.value === form.to.value) {
      toast("Выбери разное время начала и конца ночи");
      return;
    }
    data.settings.night = {
      enabled: Boolean($("#night-enabled").value),
      from: form.from.value || "22:00",
      to: form.to.value || "06:00",
      percent: clamp(Number(form.percent.value) || 0, 0, 200),
      fromDate: form.fromDate.value || "",
    };
    write(KEY.settings, data.settings);
    recalcAll();
    closeSheet();
    renderAll();
    toast(data.settings.night.enabled ? "Ночная надбавка включена" : "Ночная надбавка выключена");
    return;
  }

  if (kind === "adjust") {
    const amount = Number(form.amount.value);
    if (!amount) return;
    state.pay.month = form.month.value;
    data.adjustments.push({
      id: uid(),
      month: form.month.value,
      type: form.type.value,
      amount,
      note: form.note.value.trim(),
    });
    saveAll();
    closeSheet();
    renderAll();
    toast(form.type.value === "bonus" ? "Премия добавлена" : "Штраф добавлен");
    return;
  }

  if (kind === "payment") {
    const amount = Number(form.amount.value);
    if (!amount) return;
    state.pay.month = form.month.value;
    data.paydays.push({
      id: uid(),
      date: form.date.value,
      month: form.month.value,
      amount,
      note: form.note.value.trim(),
    });
    saveAll();
    closeSheet();
    renderAll();
    toast("Выплата добавлена");
    return;
  }

  if (kind === "name") {
    data.settings.name = form.name.value.trim();
    saveAll();
    closeSheet();
    renderProfile();
    toast("Имя сохранено");
    return;
  }

  if (kind === "plan") {
    if (form.start.value === form.end.value) {
      toast("Начало и конец совпадают — проверь время");
      return;
    }
    state.selDate = form.date.value;
    state.month = startOfMonth(parseDay(state.selDate));
    data.plans.push({
      id: uid(),
      date: form.date.value,
      start: form.start.value,
      end: form.end.value,
      name: form.name.value.trim(),
    });
    saveAll();
    closeSheet();
    renderAll();
    toast("Смена запланирована");
  }
}

function handleInput(event) {
  if (event.target.closest('[data-form="shift"]')) updateShiftPreview();
}

function handleChange(event) {
  if (event.target.closest('[data-form="shift"]')) updateShiftPreview();
  if (event.target.id === "import-file" && event.target.files && event.target.files[0]) {
    const file = event.target.files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const area = $("#import-text");
      if (area) area.value = String(reader.result || "");
    };
    reader.readAsText(file);
  }
}

/* ------------------------------------------------------------------ */
/* timer loop                                                        */
/* ------------------------------------------------------------------ */

let tickHandle = null;

function checkTimer() {
  const t = data.timer;
  if (!t) return;
  const endAt = timerEndDate(t);
  if (Date.now() >= endAt.getTime()) {
    finishTimer(t.end, true);
    return;
  }
  const p = timerProgress(t);
  const title = p.notStarted ? "Ожидает начала" : "Смена идёт";
  const subtitle = p.notStarted ? dateTitle(t.date) + " в " + t.start : hoursShort(p.elapsed) + " · до " + t.end;
  const slot = $("#timer-slot");
  if (slot) {
    const activeBar = slot.querySelector('.timer-bar[data-action="timer-sheet"]');
    if (activeBar) {
      const nameEl = activeBar.querySelector("#timer-name");
      const clockEl = activeBar.querySelector("#timer-clock");
      const earnEl = activeBar.querySelector(".timer-earn");
      if (nameEl) nameEl.textContent = title;
      if (clockEl) clockEl.textContent = subtitle;
      if (earnEl) earnEl.innerHTML = money(p.earned) + "<small>из " + money(p.expected.pay) + "</small>";
    } else {
      renderTimerBar();
    }
  }
  const sheet = $("#sheet");
  if (sheet && sheet.classList.contains("open") && sheet.querySelector('[data-sheet-kind="timer"]')) {
    const headTitle = sheet.querySelector(".sheet-head h2");
    const earnedEl = sheet.querySelector("#timer-sheet-earned");
    const statusEl = sheet.querySelector("#timer-sheet-status");
    const barEl = sheet.querySelector("#timer-sheet-bar");
    if (headTitle) headTitle.textContent = title;
    if (earnedEl) earnedEl.innerHTML = moneyNum(p.earned) + '<span class="unit">₽</span>';
    if (statusEl) statusEl.textContent = p.notStarted ? "Смена начнётся в " + t.start : "Прошло " + hoursShort(p.elapsed) + " · из " + money(p.expected.pay);
    if (barEl) barEl.style.width = p.pct + "%";
  }
}

/* ------------------------------------------------------------------ */
/* init                                                              */
/* ------------------------------------------------------------------ */

function init() {
  loadAll();
  try {
    localStorage.setItem("bk_storage_check", "1");
    localStorage.removeItem("bk_storage_check");
  } catch {
    storageError = true;
    $("#storage-warning").hidden = false;
  }
  applyTheme();
  const hash = String(location.hash || "").replace("#", "");
  let requested = hash;
  try {
    const params = new URLSearchParams(location.search);
    requested = params.get("tab") || hash;
  } catch { /* noop */ }
  if (["shifts", "report", "pay", "profile"].includes(requested)) state.screen = requested;
  document.body.dataset.booted = "1";
  if (window.matchMedia) {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", () => { if (data.settings.theme === "system") applyTheme(); });
  }
  renderAll();

  document.addEventListener("click", handleClick);
  document.addEventListener("submit", handleSubmit);
  document.addEventListener("input", handleInput);
  document.addEventListener("change", handleChange);

  const backdrop = $("#backdrop");
  if (backdrop) backdrop.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSheet();
    if (e.key === "Tab" && $("#sheet").classList.contains("open")) {
      const fields = [...$("#sheet").querySelectorAll('button, input:not([type=hidden]), summary, select, textarea')];
      const first = fields[0], last = fields[fields.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $("#sheet"))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY.timer || e.storageArea !== localStorage) return;
    if (e.newValue === e.oldValue) return;
    loadAll();
    if ($("#sheet").querySelector('[data-sheet-kind="timer"]')) closeSheet();
    renderAll();
  });
  window.addEventListener("hashchange", () => {
    const target = String(location.hash || "").replace("#", "");
    if (["shifts", "report", "pay", "profile"].includes(target) && target !== state.screen) {
      go(target);
    }
  });

  initSwipe();
  initSheetDrag();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkTimer();
  });

  if (location.protocol !== "file:") cloud.init({
    onAuth: (user) => {
      state.cloudUser = user;
      renderProfile();
    },
  });
  state.cloudUser = cloud.currentUser();

  if (data.timer) {
    const endAt = timerEndDate(data.timer);
    if (Date.now() >= endAt.getTime()) {
      finishTimer(data.timer.end, true);
    }
  }
  tickHandle = setInterval(checkTimer, 1000);
  checkTimer();

  if ("serviceWorker" in navigator && location.protocol !== "file:" && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

function initSheetDrag() {
  const panel = $("#sheet");
  let startY;
  panel.addEventListener("pointerdown", (event) => {
    if (window.innerWidth >= 850 || !event.target.closest(".sheet-grip,.sheet-head") || event.target.closest("button")) return;
    startY = event.clientY;
    panel.setPointerCapture(event.pointerId);
  });
  panel.addEventListener("pointermove", (event) => {
    if (startY === undefined) return;
    panel.style.transition = "none";
    panel.style.transform = "translate(-50%, " + Math.max(0,event.clientY - startY) + "px)";
  });
  const reset = (event) => {
    if (startY === undefined) return;
    panel.style.transition = "";
    panel.style.transform = "";
    if (event.type === "pointerup" && event.clientY - startY > 75) closeSheet();
    startY = undefined;
  };
  panel.addEventListener("pointerup", reset);
  panel.addEventListener("pointercancel", reset);
}

function initSwipe() {
  let startX = 0;
  let startY = 0;
  let active = false;
  document.addEventListener("touchstart", (e) => {
    const cal = e.target.closest("#cal");
    if (!cal || !e.touches || !e.touches.length) return;
    active = true;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener("touchcancel", () => { active = false; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (!active || !e.changedTouches || !e.changedTouches.length) return;
    active = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
    const dir = dx < 0 ? 1 : -1;
    state.month = addMonths(state.month, dir);
    state.selDate = dir > 0
      ? dayKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1))
      : dayKey(new Date(state.month.getFullYear(), state.month.getMonth() + 1, 0));
    renderShifts();
  }, { passive: true });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

export {
  data,
  state,
  calcShift,
  monthStats,
  startTimer,
  finishTimer,
  timerStartDate,
  timerEndDate,
  timerProgress,
  renderAll,
  renderShifts,
  renderPay,
  renderReport,
  renderProfile,
  loadAll,
  applyTheme,
  importPayload,
  exportPayload,
};
