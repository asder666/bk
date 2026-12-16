/* BK Shift — учёт смен, зарплаты и выплат */
import * as cloud from "./cloud.js";

const KEY = {
  shifts: "bk_shifts",
  rates: "bk_rates",
  paydays: "bk_paydays",
  plans: "bk_plans",
  adjustments: "bk_adjustments",
  templates: "bk_templates",
  settings: "bk_settings",
  timer: "bk_timer",
  cloud: "bk_cloud_cfg",
};

const VERSION = "2.0";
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
  goal: 0,
  night: { enabled: false, from: "22:00", to: "06:00", percent: 20, fromDate: "" },
};

const state = {
  screen: "shifts",
  month: startOfMonth(new Date()),
  selDate: dayKey(new Date()),
  report: { period: "month", anchor: startOfMonth(new Date()) },
  pay: { month: monthOf(new Date()), view: "calc" },
  quick: { template: "", dates: new Set(), mode: "plan", month: startOfMonth(new Date()) },
  undo: null,
  cloudUser: null,
  cloudSaving: false,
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

function moneyShort(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) >= 100000) return Math.round(v / 1000) + "к";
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

function timeLabel(t) {
  return t || "—";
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

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    toast("Не удалось сохранить данные: хранилище переполнено");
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
  cloud.schedulePush(exportPayload());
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
      return normalizeShift({ ...s, id: s.id || uid() });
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
  data.templates = data.templates.map((t) => (t.id ? t : { ...t, id: uid() }));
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

function importPayload(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Некорректный файл");
  const known = ["shifts", "rates", "paydays"].some((k) => Array.isArray(payload[k]));
  if (!known) throw new Error("В файле нет данных BK Shift");
  if (Array.isArray(payload.shifts)) data.shifts = payload.shifts.map((s) => normalizeShift({ ...s, id: s.id || uid() }));
  if (Array.isArray(payload.rates) && payload.rates.length) data.rates = payload.rates;
  if (Array.isArray(payload.paydays)) data.paydays = payload.paydays.map((p) => ({ ...p, id: p.id || uid() }));
  if (Array.isArray(payload.plans)) data.plans = payload.plans.map((p) => ({ ...p, id: p.id || uid() }));
  if (Array.isArray(payload.adjustments)) data.adjustments = payload.adjustments.map((a) => ({ ...a, id: a.id || uid() }));
  if (Array.isArray(payload.templates)) data.templates = payload.templates.map((t) => ({ ...t, id: t.id || uid() }));
  if (payload.settings && typeof payload.settings === "object") {
    data.settings = { ...DEFAULT_SETTINGS, ...payload.settings };
    data.settings.night = { ...DEFAULT_SETTINGS.night, ...(payload.settings.night || {}) };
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
  if (!night || !night.enabled || !night.from || !night.to) return 0;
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
  return {
    ...t,
    lastPay: last ? Number(last.pay) || 0 : 0,
    bonus,
    fine,
    earned: t.pay + bonus - fine,
    received,
    diff: t.pay + bonus - fine - received,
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
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5" width="17.6" height="16" rx="4"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V12M12 20V5M19 20v-5"/></svg>',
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
  flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21c3.6 0 6.2-2.4 6.2-5.8 0-4.6-4.2-6.2-3.4-11.2-3.1 1-5.2 3.9-5.2 6.6 0 1.4-.5 2-1.3 2-1 0-1.6-.8-1.8-1.8-1 1.4-1.5 2.8-1.5 4.4C5 18.6 8.4 21 12 21Z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.6 9.4 17.5 19.6 6.6"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11M7.5 10.2 12 14.7l4.5-4.5M4.5 19.5h15"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5v-11M7.5 13.8 12 9.3l4.5 4.5M4.5 4.5h15"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.2 18.5h9.6a3.7 3.7 0 0 0 .4-7.4 5.2 5.2 0 0 0-9.9-1.4 3.9 3.9 0 0 0-.1 8.8Z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5.4v13.2L18.6 12 8 5.4Z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>',
  template: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M4 10h16M10 10v10"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.4A8.4 8.4 0 0 1 9.6 4a8.6 8.6 0 1 0 10.4 10.4Z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5 17 7M7 17l-1.5 1.5"/></svg>',
  monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2.6"/><path d="M9 20h6M12 17v3"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 5.2c2.8-1 5.5-.7 7.5 1.2 2-1.9 4.7-2.2 7.5-1.2v13c-2.8-1-5.5-.7-7.5 1.2-2-1.9-4.7-2.2-7.5-1.2v-13Z"/><path d="M12 6.4v13"/></svg>',
  burger: '<svg class="burger" viewBox="0 0 64 58" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M26 9.5 30 4.5l3.4 3 3.6-3 3.6 3L44 4.5"/><path d="M21 15.5c2 0 3 .8 4 0 1.3-1 2.7-1 4 0 1.3 1 2.7 1 4 0 1.3-1 2.7-1 4 0 1.3 1 2.7 1 4 0"/><path d="M13.5 26.5C13.5 19.5 21.5 16 32 16s18.5 3.5 18.5 10.5"/><path d="M11.5 30.5h41"/><path d="M14 34.5c0 2.4 1.6 3.6 4 3.6h28c2.4 0 4-1.2 4-3.6"/><path d="M15 42h34c0 4.6-3 7.5-8 7.5H23c-5 0-8-2.9-8-7.5Z"/></svg>',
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
  if (meta) meta.setAttribute("content", dark ? "#120d0b" : "#f8f1ea");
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
  });
  document.querySelectorAll(".screen").forEach((s) => {
    s.classList.toggle("active", s.id === "screen-" + state.screen);
  });
}

function go(screen) {
  state.screen = screen;
  if (history.replaceState && ["shifts", "report", "pay", "profile"].includes(screen)) {
    history.replaceState(null, "", "#" + screen);
  }
  renderNav();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderShifts() {
  const root = $("#screen-shifts");
  if (!root) return;
  const mk = monthOf(state.month);
  const stats = monthStats(mk);
  const goal = Number(data.settings.goal) || 0;
  const progress = goal > 0 ? clamp(stats.pay / goal, 0, 1) : 0;
  const done = goal > 0 && stats.pay >= goal;
  const rest = Math.max(0, goal - stats.pay);
  const restHours = currentRate() > 0 ? rest / currentRate() : 0;
  const planCount = plansOfMonth(mk).length;

  const heroHtml = '<div class="hero">' +
    '<div class="hero-main">' +
    '<div class="hero-label">Заработано за месяц</div>' +
    '<div class="hero-sum">' + moneyShort(stats.pay) + '<span class="unit">₽</span></div>' +
    '</div>' +
    '<div class="hero-hours">' + ICON.clock + '<span>' + String(Math.round(stats.paidMins / 6) / 10).replace(".", ",") + '<span class="unit">ч</span></span></div>' +
    '</div>';

  const monthRows = '<div class="rows">' +
    '<div class="row"><span class="ico">' + ICON.calendar + '</span><span class="lbl">Смены</span><span class="val">' + stats.count + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Часы</span><span class="val">' + hoursShort(stats.paidMins) + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.flame + '</span><span class="lbl">Прошлая смена</span><span class="val">' + (stats.lastPay ? money(stats.lastPay) : "—") + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.utensils + '</span><span class="lbl">Обеды за месяц</span><span class="val">' + stats.lunches + '</span></div>' +
    '</div>' +
    (planCount ? '<div class="row"><span class="ico">' + ICON.template + '</span><span class="lbl">Запланировано</span><span class="val">' + money(stats.planned) + '</span></div>' : "");

  const goalHtml = goal > 0
    ? '<div class="goal"><span class="' + (done ? "burger done" : "burger") + '">' + ICON.burger + '</span>' +
      '<div class="goal-text">' +
      '<div class="goal-title">' + (done ? "Цель достигнута" : "До цели " + money(rest)) + '</div>' +
      '<div class="goal-sub">' + (done ? "Готово " + Math.round(progress * 100) + "%" : "≈ " + Math.round(restHours) + " ч по текущей ставке") + '</div>' +
      '<div class="bar"><i style="width:' + Math.round(progress * 100) + '%"></i></div>' +
      '</div></div>'
    : '<div class="goal"><span class="burger">' + ICON.burger + '</span>' +
      '<div class="goal-text"><div class="goal-title">Цель на месяц</div>' +
      '<div class="goal-sub">Задай сумму, и появится прогресс</div></div>' +
      '<button class="btn sm ghost" data-action="goal-sheet">Задать</button></div>';

  root.innerHTML = '<div class="layout">' +
    '<div>' + heroHtml +
    '<div class="timer-slot" id="timer-slot">' + timerBarHtml() + '</div>' +
    '<div class="card">' +
    '<div class="month-head">' +
    '<button class="nav-arrow" data-action="month" data-dir="-1" aria-label="Предыдущий месяц">' + ICON.left + '</button>' +
    '<div class="month-title">' + monthTitle(mk) + '</div>' +
    '<button class="nav-arrow" data-action="month" data-dir="1" aria-label="Следующий месяц">' + ICON.right + '</button>' +
    '</div>' +
    '<div class="weekdays">' + WEEKDAYS.map((d) => '<span>' + d + '</span>').join("") + '</div>' +
    calendarHtml(state.month) +
    '<div class="cal-legend"><span><i style="background:var(--accent)"></i>отработано</span>' +
    '<span><i style="border:1px dashed var(--accent);background:transparent"></i>план</span>' +
    '<span>нажми на дату, чтобы добавить или изменить смену</span></div>' +
    '</div>' +
    (stats.count === 0 && planCount === 0 ? emptyHintHtml() : "") +
    '</div>' +
    '<div class="side">' +
    '<div class="card"><h3 class="card-title">Итоги месяца</h3>' + monthRows + goalHtml + '</div>' +
    '<div class="card" id="day-card">' + dayCardHtml(state.selDate) + '</div>' +
    '</div></div>';

  renderTimerBar();
}

function emptyHintHtml() {
  return '<div class="card" style="margin-top:14px;text-align:center">' +
    '<div style="font-size:15px;font-weight:700;margin-bottom:4px">Пока пусто</div>' +
    '<div class="hint" style="max-width:340px;margin:0 auto 12px">Нажми на любую дату в календаре или добавь смену кнопкой ниже. Ставка по умолчанию — 240 ₽/ч, её можно поменять в профиле.</div>' +
    '<button class="btn primary" data-action="add-shift" data-date="' + dayKey(new Date()) + '">' + ICON.plus + ' Добавить смену</button>' +
    '</div>';
}

function calendarHtml(monthDate) {
  const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  const shift = (first.getDay() + 6) % 7;
  const today = dayKey(new Date());
  const cells = [];
  for (let i = 0; i < shift; i += 1) cells.push('<div class="cal-cell empty"></div>');
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = new Date(monthDate.getFullYear(), monthDate.getMonth(), d);
    const key = dayKey(date);
    const list = shiftsOn(key);
    const plans = plansOn(key);
    const pay = list.reduce((s, x) => s + (Number(x.pay) || 0), 0);
    const mins = list.reduce((s, x) => s + (Number(x.paidMins) || 0), 0);
    const planPaid = plans.reduce((s, p) => s + calcShift(p.start, p.end, rateFor(p.date), p.date).paidMins, 0);
    const cls = ["cal-cell"];
    if (list.length) cls.push("has");
    if (key === today) cls.push("today");
    if (key === state.selDate) cls.push("selected");
    if (!list.length && plans.length) cls.push("planned");
    let sub = "";
    if (list.length) {
      sub = '<div class="h">' + hoursTick(mins) + '</div><div class="p">' + moneyShort(pay) + ' ₽</div>';
    } else if (plans.length) {
      sub = '<div class="h">' + hoursTick(planPaid) + '</div><div class="p">план</div>';
    }
    cells.push('<button class="' + cls.join(" ") + '" data-action="day" data-date="' + key + '" aria-label="' + dateTitleFull(key) + '">' +
      (list.length ? '<i class="badge"></i>' : "") + '<span class="d">' + d + '</span>' + sub + '</button>');
  }
  return '<div class="cal" id="cal">' + cells.join("") + '</div>';
}

function dayCardHtml(key) {
  const list = shiftsOn(key);
  const plans = plansOn(key);
  const d = parseDay(key);
  const isToday = key === dayKey(new Date());
  const totalPay = list.reduce((s, x) => s + (Number(x.pay) || 0), 0);
  let html = '<div class="day-head">' +
    '<span class="big">' + dateTitle(key) + '</span>' +
    '<span class="pill neutral">' + WEEKDAYS[(d.getDay() + 6) % 7] + (isToday ? " · сегодня" : "") + '</span>' +
    '<button class="icon-btn" style="margin-left:auto;width:32px;height:32px" data-action="add-shift" data-date="' + key + '" aria-label="Добавить смену">' + ICON.plus + '</button>' +
    '</div>';
  html += list.map((s) =>
    '<button class="shift-line" data-action="edit-shift" data-id="' + s.id + '">' +
    '<div><div class="time">' + timeLabel(s.start) + ' — ' + timeLabel(s.end) + '</div>' +
    '<div class="meta">' + hoursShort(s.paidMins) + ' · обед ' + s.deductMins + ' мин · ' + s.rate + ' ₽/ч</div></div>' +
    '<div class="pay">' + money(s.pay) + '</div></button>').join("");
  html += plans.map((p) =>
    '<div class="shift-line plan"><div><div class="time">' + timeLabel(p.start) + ' — ' + timeLabel(p.end) + ' <span class="pill">план</span></div>' +
    '<div class="meta">' + (p.name ? esc(p.name) : "Запланированная смена") + '</div></div>' +
    '<button class="btn sm" data-action="start-plan" data-id="' + p.id + '">' + ICON.play + ' Начать</button></div>').join("");
  if (!list.length && !plans.length) html += '<div class="empty">Смен нет. Нажми + или кнопку ниже.</div>';
  html += '<div class="btn-row" style="margin-top:12px">' +
    '<button class="btn primary" style="flex:1" data-action="add-shift" data-date="' + key + '">' + ICON.plus + ' Добавить смену</button>' +
    (list.length ? '<button class="btn" data-action="day-total" data-date="' + key + '" title="Итого за день">' + money(totalPay) + '</button>' : "") +
    '</div>';
  return html;
}

function timerBarHtml() {
  const t = data.timer;
  if (!t) {
    return '<button class="timer-bar" data-action="timer-new">' +
      '<span class="timer-dot" style="background:var(--ink-3);box-shadow:none;animation:none"></span>' +
      '<span class="timer-name">Смена сейчас</span>' +
      '<span class="timer-clock">запустить таймер</span>' +
      '<span class="timer-earn">' + ICON.play + '</span></button>';
  }
  const rate = rateFor(t.date);
  const expected = calcShift(t.start, t.end, rate, t.date).pay;
  const now = new Date();
  const nowTime = pad(now.getHours()) + ":" + pad(now.getMinutes());
  const elapsed = Math.max(0, Math.min(durationMins(t.start, t.end), durationMins(t.start, nowTime)));
  const earned = calcShift(t.start, nowTime, rate, t.date).pay;
  return '<button class="timer-bar" data-action="timer-sheet">' +
    '<span class="timer-dot"></span>' +
    '<span><span class="timer-name" style="display:block">Смена идёт</span>' +
    '<span class="timer-clock" id="timer-clock">' + hoursShort(elapsed) + ' · до ' + t.end + '</span></span>' +
    '<span class="timer-earn">' + money(earned) + '<br><span>из ' + money(expected) + '</span></span></button>';
}

function renderTimerBar() {
  const slot = $("#timer-slot");
  if (slot) slot.innerHTML = timerBarHtml();
}

/* ------------------------------------------------------------------ */
/* charts                                                            */
/* ------------------------------------------------------------------ */

function cumulativeChart(values, labels) {
  const w = 360;
  const h = 152;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 20;
  const n = Math.max(values.length, 1);
  const max = Math.max(1, ...values);
  const stepX = n > 1 ? (w - padL - padR) / (n - 1) : 0;
  const pts = values.map((v, i) => [
    padL + i * stepX,
    h - padB - (v / max) * (h - padT - padB),
  ]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const area = line + " L " + pts[pts.length - 1][0].toFixed(1) + " " + (h - padB) + " L " + pts[0][0].toFixed(1) + " " + (h - padB) + " Z";
  const grid = [0, 0.5, 1].map((k) => {
    const y = h - padB - k * (h - padT - padB);
    return '<line class="gl" x1="' + padL + '" x2="' + (w - padR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke-dasharray="2 4" />';
  }).join("");
  const xLabels = labels.length
    ? '<text class="lbl" x="' + padL + '" y="' + (h - 5) + '">' + esc(labels[0]) + '</text>' +
      '<text class="lbl" x="' + (w - padR) + '" y="' + (h - 5) + '" text-anchor="end">' + esc(labels[labels.length - 1]) + '</text>'
    : "";
  return '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none">' +
    '<defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="var(--accent)" stop-opacity=".34"/>' +
    '<stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>' +
    '</linearGradient></defs>' + grid +
    '<path d="' + area + '" fill="url(#area)"/>' +
    '<path class="ln" d="' + line + '"/>' +
    '<circle class="dot" cx="' + pts[pts.length - 1][0].toFixed(1) + '" cy="' + pts[pts.length - 1][1].toFixed(1) + '" r="3.4"/>' +
    xLabels + '</svg>';
}

function barsChart(values, labels, alt) {
  const w = 360;
  const h = 150;
  const padT = 14;
  const padB = 22;
  const max = Math.max(1, ...values);
  const slot = (w - 8) / values.length;
  const bw = Math.min(18, slot * 0.56);
  const bars = values.map((v, i) => {
    const bh = Math.max(v > 0 ? 3 : 0, (v / max) * (h - padT - padB));
    const x = 4 + i * slot + (slot - bw) / 2;
    const y = h - padB - bh;
    return '<rect class="bar' + (alt ? " alt" : "") + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
      '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="4"/>' +
      '<text class="lbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + esc(labels[i] || "") + '</text>';
  }).join("");
  return '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none">' +
    '<line class="gl" x1="4" x2="' + (w - 4) + '" y1="' + (h - padB) + '" y2="' + (h - padB) + '"/>' + bars + '</svg>';
}

/* ------------------------------------------------------------------ */
/* render: report                                                    */
/* ------------------------------------------------------------------ */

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
    return { start, end: addDays(new Date(), 1) };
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

function previousRange() {
  const r = state.report;
  const anchor = r.anchor instanceof Date ? r.anchor : new Date();
  if (r.period === "week") return { start: addDays(anchor, -7), end: anchor };
  if (r.period === "year") return { start: new Date(anchor.getFullYear() - 1, 0, 1), end: new Date(anchor.getFullYear(), 0, 1) };
  if (r.period === "all") return null;
  return { start: addMonths(anchor, -1), end: anchor };
}

function renderReport() {
  const root = $("#screen-report");
  if (!root) return;
  const { start, end } = reportRange();
  const list = rangeShifts(start, end);
  const totals = shiftTotals(list);
  const prev = previousRange();
  const prevList = prev ? rangeShifts(prev.start, prev.end) : [];
  const prevTotals = shiftTotals(prevList);

  let chartTitle = "Накопление заработка";
  let chartHtml = "";
  if (state.report.period === "week" || state.report.period === "month") {
    const days = [];
    const labels = [];
    let acc = 0;
    for (let d = new Date(start); d < end; d = addDays(d, 1)) {
      const key = dayKey(d);
      const dayPay = data.shifts.filter((s) => s.date === key).reduce((sum, s) => sum + Number(s.pay || 0), 0);
      acc += dayPay;
      days.push(acc);
      labels.push(String(d.getDate()));
    }
    chartHtml = cumulativeChart(days, labels);
  } else {
    chartTitle = "Доход по месяцам";
    const year = (state.report.period === "year") ? start.getFullYear() : new Date().getFullYear();
    const values = MONTHS.map((_, i) => {
      const mk = year + "-" + pad(i + 1);
      return shiftsOfMonth(mk).reduce((sum, s) => sum + Number(s.pay || 0), 0);
    });
    chartHtml = barsChart(values, MONTHS.map((m) => m[0]), false);
  }

  const yearBars = (() => {
    const year = new Date().getFullYear();
    const income = MONTHS.map((_, i) => shiftsOfMonth(year + "-" + pad(i + 1)).reduce((s, x) => s + Number(x.pay || 0), 0));
    const hrs = MONTHS.map((_, i) => shiftsOfMonth(year + "-" + pad(i + 1)).reduce((s, x) => s + Number(x.paidMins || 0), 0) / 60);
    return '<div class="card"><h3 class="card-title">' + ICON.chart + ' Доход по месяцам · ' + year + '</h3>' +
      barsChart(income, MONTHS.map((m) => m[0]), false) +
      '<h3 class="card-title" style="margin-top:16px">Часы по месяцам · ' + year + '</h3>' +
      barsChart(hrs.map((v) => Math.round(v)), MONTHS.map((m) => m[0]), true) + '</div>';
  })();

  const cmp = prev
    ? '<div class="card"><h3 class="card-title">Сравнение с прошлым периодом</h3>' +
      '<table class="cmp"><thead><tr><th></th><th>Сейчас</th><th>Было</th></tr></thead><tbody>' +
      [["Заработок", money(totals.pay), money(prevTotals.pay)],
       ["Часы", hoursShort(totals.paidMins), hoursShort(prevTotals.paidMins)],
       ["Смены", totals.count, prevTotals.count],
       ["Обеды", totals.lunches, prevTotals.lunches]].map((r) =>
        '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td class="dim">' + r[2] + '</td></tr>').join("") +
      '</tbody></table></div>'
    : "";

  const history = [...list].reverse().slice(0, 40).map((s) => {
    const d = parseDay(s.date);
    return '<button class="item" data-action="edit-shift" data-id="' + s.id + '" style="width:100%;text-align:left">' +
      '<div class="main"><div class="t1">' + d.getDate() + " " + MONTHS_GEN[d.getMonth()] + ' · ' + timeLabel(s.start) + '—' + timeLabel(s.end) + '</div>' +
      '<div class="t2">' + hoursShort(s.paidMins) + ' · обед ' + s.deductMins + ' мин' + (s.nightMins ? ' · ночь ' + hoursShort(s.nightMins) : '') + '</div></div>' +
      '<div class="amount">' + money(s.pay) + '</div></button>';
  }).join("");

  const options = [];
  const now = new Date();
  for (let i = 0; i < 14; i += 1) {
    const d = addMonths(now, -i);
    options.push('<option value="' + monthOf(d) + '"' + (i === 1 ? " selected" : "") + '>' + monthTitle(monthOf(d)) + '</option>');
  }
  const cmpA = options.join("");
  const options2 = [];
  for (let i = 0; i < 14; i += 1) {
    const d = addMonths(now, -i);
    options2.push('<option value="' + monthOf(d) + '"' + (i === 0 ? " selected" : "") + '>' + monthTitle(monthOf(d)) + '</option>');
  }

  root.innerHTML = '<h1 class="page-title">Отчёт</h1>' +
    '<div class="report-grid">' +
    '<div>' +
    '<div class="card" style="margin-bottom:14px">' +
    '<div class="seg" style="margin-bottom:14px">' +
    [["week", "Неделя"], ["month", "Месяц"], ["year", "Год"], ["all", "Всё"]].map((p) =>
      '<button data-action="report-period" data-period="' + p[0] + '" class="' + (state.report.period === p[0] ? "active" : "") + '">' + p[1] + '</button>').join("") +
    '</div>' +
    '<div class="month-head" style="padding-top:0">' +
    '<button class="nav-arrow" data-action="report-shift" data-dir="-1">' + ICON.left + '</button>' +
    '<div class="month-title">' + rangeLabel(start, end) + '</div>' +
    '<button class="nav-arrow" data-action="report-shift" data-dir="1">' + ICON.right + '</button>' +
    '</div>' +
    '<div class="hero-label">' + (state.report.period === "all" ? "Заработано всего" : "Заработано за период") + '</div>' +
    '<div class="hero-sum" style="font-size:clamp(30px,7vw,44px)">' + moneyShort(totals.pay) + '<span class="unit">₽</span></div>' +
    '<div class="hint" style="margin-top:6px">' + totals.count + ' ' + plural(totals.count, "смена", "смены", "смен") + ' · ' + hours(totals.paidMins) + ' оплачено</div>' +
    '</div>' +
    '<div class="card"><div class="tiles">' +
    '<div class="tile"><div class="v">' + hoursShort(totals.paidMins) + '</div><div class="l">Оплачено</div></div>' +
    '<div class="tile"><div class="v">' + hoursShort(totals.totalMins) + '</div><div class="l">На работе</div></div>' +
    '<div class="tile"><div class="v">' + hoursShort(totals.deduct) + '</div><div class="l">Перерывы</div></div>' +
    '<div class="tile"><div class="v">' + totals.lunches + '</div><div class="l">Обеды</div></div>' +
    '<div class="tile"><div class="v">' + (totals.count ? money(totals.pay / totals.count) : "—") + '</div><div class="l">Средняя смена</div></div>' +
    '<div class="tile"><div class="v">' + hoursShort(totals.nightMins) + '</div><div class="l">Ночных часов</div></div>' +
    '</div></div>' +
    '<div class="card" style="margin-top:14px"><h3 class="card-title">' + ICON.chart + ' ' + chartTitle + '</h3>' + chartHtml + '</div>' +
    (cmp ? '<div style="margin-top:14px">' + cmp + '</div>' : "") +
    '<div class="card" style="margin-top:14px"><h3 class="card-title">' + ICON.calendar + ' История смен</h3>' +
    '<div class="list">' + (history || '<div class="empty">В этом периоде смен нет</div>') + '</div></div>' +
    '<div class="card" style="margin-top:14px"><h3 class="card-title">' + ICON.chart + ' Сравнить два месяца</h3>' +
    '<div class="grid-2" style="margin-bottom:12px"><label class="field"><span>Месяц A</span><select id="cmp-a">' + cmpA + '</select></label>' +
    '<label class="field"><span>Месяц B</span><select id="cmp-b">' + options2.join("") + '</select></label></div>' +
    '<div id="cmp-result"></div></div>' +
    '</div>' +
    '<div class="side">' + yearBars + '</div>' +
    '</div>';

  renderMonthCompare();
}

function renderMonthCompare() {
  const a = $("#cmp-a");
  const b = $("#cmp-b");
  const out = $("#cmp-result");
  if (!a || !b || !out || !a.value || !b.value) return;
  const A = monthStats(a.value);
  const B = monthStats(b.value);
  const rows = [
    ["Заработок", money(A.pay), money(B.pay)],
    ["Часы", hoursShort(A.paidMins), hoursShort(B.paidMins)],
    ["Смены", A.count, B.count],
    ["Обеды", A.lunches, B.lunches],
    ["Премии", A.bonus ? money(A.bonus) : "—", B.bonus ? money(B.bonus) : "—"],
    ["Штрафы", A.fine ? money(A.fine) : "—", B.fine ? money(B.fine) : "—"],
  ];
  out.innerHTML = '<table class="cmp"><thead><tr><th></th><th>' + monthTitle(a.value) + '</th><th>' + monthTitle(b.value) + '</th></tr></thead><tbody>' +
    rows.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>').join("") + '</tbody></table>';
}

/* ------------------------------------------------------------------ */
/* render: pay                                                       */
/* ------------------------------------------------------------------ */

function renderPay() {
  const root = $("#screen-pay");
  if (!root) return;
  const mk = state.pay.month;
  const st = monthStats(mk);
  const payments = paymentsOfMonth(mk);
  const progress = st.earned > 0 ? clamp(st.received / st.earned, 0, 1) : 0;

  const calc = '<div class="card">' +
    '<div class="hero-label">Итого за месяц</div>' +
    '<div class="hero-sum" style="font-size:clamp(32px,8vw,46px)">' + moneyShort(st.earned) + '<span class="unit">₽</span></div>' +
    '<div class="rows" style="margin-top:12px">' +
    '<div class="row"><span class="ico">' + ICON.check + '</span><span class="lbl">Получено</span><span class="val">' + money(st.received) + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Разница</span><span class="val" style="color:' + (st.diff > 0 ? "var(--accent)" : "inherit") + '">' + money(st.diff) + '</span></div>' +
    '</div>' +
    '<div class="bar" style="margin-top:14px"><i style="width:' + Math.round(progress * 100) + '%"></i></div>' +
    '<div class="hint" style="margin-top:6px">Получено ' + Math.round(progress * 100) + '% от начисленного</div>' +
    '</div>' +
    '<div class="card" style="margin-top:14px"><h3 class="card-title">Начисления</h3>' +
    '<div class="rows">' +
    '<div class="row"><span class="ico">' + ICON.calendar + '</span><span class="lbl">За смены</span><span class="val">' + money(st.pay) + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.gift + '</span><span class="lbl">Премия</span><span class="val">' + (st.bonus ? "+" + money(st.bonus) : "—") + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.minus + '</span><span class="lbl">Штраф</span><span class="val">' + (st.fine ? "−" + money(st.fine) : "—") + '</span></div>' +
    '</div>' +
    '<button class="btn block" style="margin-top:10px;color:var(--accent);background:transparent;border-color:transparent" data-action="adjust-sheet">+ Премия или штраф</button>' +
    (st.bonus || st.fine ? '<div class="hint" style="text-align:center;margin-top:6px">' + (st.bonus ? "Премия учтена" : "Премия пока не учтена") + '</div>' : '<div class="hint" style="text-align:center;margin-top:6px">Премия пока не учтена</div>') +
    '</div>' +
    '<div class="card" style="margin-top:14px"><h3 class="card-title">Выплаты за месяц</h3>' +
    '<div class="list">' + (payments.length ? payments.map((p) => '<div class="item"><div class="main"><div class="t1">' + dateTitleFull(p.date) + '</div>' +
      '<div class="t2">' + (p.note ? esc(p.note) : "выплата") + (p.month && p.month !== String(p.date).slice(0, 7) ? " · за " + monthTitle(p.month) : "") + '</div></div>' +
      '<div class="amount plus">+' + money(p.amount) + '</div>' +
      '<button class="trash" data-action="del-payment" data-id="' + p.id + '" aria-label="Удалить выплату">' + ICON.trash + '</button></div>').join("")
      : '<div class="empty">Выплат ещё нет</div>') + '</div>' +
    '<button class="btn block" style="margin-top:12px" data-action="payment-sheet">' + ICON.plus + ' Добавить выплату</button>' +
    '</div>';

  const history = '<div class="card"><h3 class="card-title">История выплат</h3>' +
    '<div class="list">' + (data.paydays.length ? [...data.paydays].sort((a, b) => String(b.date).localeCompare(String(a.date))).map((p) => {
      const acc = p.month || String(p.date).slice(0, 7);
      return '<div class="item"><div class="main"><div class="t1">' + money(p.amount) + ' · ' + (p.note ? esc(p.note) : "выплата") + '</div>' +
        '<div class="t2">за ' + monthTitle(acc) + ' · поступило ' + dateTitleFull(p.date) + '</div></div>' +
        '<button class="trash" data-action="del-payment" data-id="' + p.id + '" aria-label="Удалить">' + ICON.trash + '</button></div>';
    }).join("") : '<div class="empty">Выплат ещё нет</div>') + '</div>' +
    '<button class="btn block" style="margin-top:12px" data-action="payment-sheet">' + ICON.plus + ' Добавить выплату</button></div>';

  const adjustments = data.adjustments.filter((a) => a.month === mk);

  root.innerHTML = '<h1 class="page-title">Выплаты</h1>' +
    '<div class="layout"><div>' +
    '<div class="month-head"><button class="nav-arrow" data-action="pay-month" data-dir="-1">' + ICON.left + '</button>' +
    '<div class="month-title">' + monthTitle(mk) + '</div>' +
    '<button class="nav-arrow" data-action="pay-month" data-dir="1">' + ICON.right + '</button></div>' +
    '<div class="seg" style="margin-bottom:14px">' +
    '<button data-action="pay-view" data-view="calc" class="' + (state.pay.view === "calc" ? "active" : "") + '">Расчёт</button>' +
    '<button data-action="pay-view" data-view="history" class="' + (state.pay.view === "history" ? "active" : "") + '">История</button></div>' +
    (state.pay.view === "calc" ? calc : history) +
    '</div><div class="side">' +
    '<div class="card"><h3 class="card-title">Премии и штрафы · ' + monthTitle(mk) + '</h3>' +
    '<div class="list">' + (adjustments.length ? adjustments.map((a) => '<div class="item"><div class="main"><div class="t1">' +
      (a.type === "bonus" ? "Премия" : "Штраф") + '</div><div class="t2">' + (a.note ? esc(a.note) : "за " + monthTitle(a.month)) + '</div></div>' +
      '<div class="amount ' + (a.type === "bonus" ? "plus" : "minus") + '">' + (a.type === "bonus" ? "+" : "−") + money(a.amount) + '</div>' +
      '<button class="trash" data-action="del-adjust" data-id="' + a.id + '" aria-label="Удалить">' + ICON.trash + '</button></div>').join("")
      : '<div class="empty">Пока ничего не добавлено</div>') + '</div></div>' +
    '</div></div>';
}

/* ------------------------------------------------------------------ */
/* render: profile                                                   */
/* ------------------------------------------------------------------ */

function renderProfile() {
  const root = $("#screen-profile");
  if (!root) return;
  const name = data.settings.name || "Гость";
  const signed = state.cloudUser;
  const themeName = { light: "Светлая", dark: "Тёмная", system: "Как в системе" }[data.settings.theme || "system"];
  const accentName = {
    bk: "BK", red: "Красный", yellow: "Жёлтый", green: "Зелёный", blue: "Синий", purple: "Фиолетовый",
  }[data.settings.accent || "bk"];
  const night = data.settings.night;
  const rate = currentRate();

  root.innerHTML = '<h1 class="page-title">Профиль</h1>' +
    '<div class="layout"><div>' +
    '<div class="card"><div class="profile-head">' +
    '<span class="avatar">' + ICON.user + '</span>' +
    '<div style="flex:1;min-width:0"><div class="nm">' + esc(name) + '</div>' +
    '<div class="sub">' + (signed ? esc(signed.email || "Google") : "Гостевой режим · данные в этом браузере") + '</div></div>' +
    '<button class="icon-btn" data-action="name-sheet" aria-label="Изменить имя">' + ICON.edit + '</button>' +
    '</div>' +
    '<div class="btn-row" style="margin-top:14px">' +
    (signed
      ? '<button class="btn" data-action="cloud-sheet">' + ICON.cloud + ' Облако</button><button class="btn ghost" data-action="cloud-signout">Выйти</button>'
      : '<button class="btn primary" style="flex:1" data-action="cloud-sheet">' + ICON.cloud + ' Подключить Google</button>') +
    '</div>' +
    (signed ? '<div class="hint" style="margin-top:8px">Синхронизация включена. Изменения уходят в облако автоматически.</div>' : '<div class="hint" style="margin-top:8px">Пока данные хранятся только на этом устройстве. Firebase-конфигурацию можно вставить позже — настройки и смены останутся.</div>') +
    '</div>' +

    '<div class="group-label">Расчёт</div>' +
    '<div class="card"><div class="rows">' +
    '<div class="row click" data-action="rate-sheet"><span class="ico">' + ICON.wallet + '</span><span class="lbl">Ставка</span><span class="val">' + rate + ' ₽/ч</span><span class="chev">' + ICON.right + '</span></div>' +
    '<div class="row click" data-action="goal-sheet"><span class="ico">' + ICON.target + '</span><span class="lbl">Цель на месяц</span><span class="val">' + (data.settings.goal ? money(data.settings.goal) : "не задана") + '</span><span class="chev">' + ICON.right + '</span></div>' +
    '<div class="row click" data-action="night-sheet"><span class="ico">' + ICON.moon + '</span><span class="lbl">Ночные часы</span><span class="val">' + (night.enabled ? night.percent + "%" : "выкл") + '</span><span class="chev">' + ICON.right + '</span></div>' +
    '<div class="row click" data-action="templates-sheet"><span class="ico">' + ICON.template + '</span><span class="lbl">Шаблоны смен</span><span class="val">' + data.templates.length + '</span><span class="chev">' + ICON.right + '</span></div>' +
    '</div></div>' +

    '<div class="group-label">Данные</div>' +
    '<div class="card"><div class="rows">' +
    '<div class="row click" data-action="quick-sheet"><span class="ico">' + ICON.calendar + '</span><span class="lbl">Быстрое заполнение</span><span class="chev">' + ICON.right + '</span></div>' +
    '<div class="row click" data-action="backup-sheet"><span class="ico">' + ICON.download + '</span><span class="lbl">Резервная копия</span><span class="chev">' + ICON.right + '</span></div>' +
    '</div></div>' +

    '<div class="group-label">Приложение</div>' +
    '<div class="card"><div class="rows">' +
    '<div class="row click" data-action="palette-sheet"><span class="ico">' + ICON.palette + '</span><span class="lbl">Оформление</span><span class="val">' + themeName + ' · ' + accentName + '</span><span class="chev">' + ICON.right + '</span></div>' +
    '<a class="row click" href="old.html" style="text-decoration:none;color:inherit"><span class="ico">' + ICON.book + '</span><span class="lbl">Старая версия</span><span class="chev">' + ICON.right + '</span></a>' +
    '</div></div>' +
    '</div><div class="side">' +
    '<div class="card"><h3 class="card-title">Всего в приложении</h3>' +
    '<div class="tiles">' +
    '<div class="tile"><div class="v">' + data.shifts.length + '</div><div class="l">Смен</div></div>' +
    '<div class="tile"><div class="v">' + hoursShort(data.shifts.reduce((s, x) => s + Number(x.paidMins || 0), 0)) + '</div><div class="l">Оплачено</div></div>' +
    '<div class="tile"><div class="v">' + moneyShort(data.shifts.reduce((s, x) => s + Number(x.pay || 0), 0)) + ' ₽</div><div class="l">Заработано</div></div>' +
    '<div class="tile"><div class="v">' + data.paydays.length + '</div><div class="l">Выплат</div></div>' +
    '</div>' +
    '<div class="hint" style="margin-top:12px">BK Shift ' + VERSION + '. Данные совместимы со старым калькулятором: обе версии читают один и тот же набор смен, ставок и выплат.</div>' +
    '</div>' +
    '</div></div>';
}

/* ------------------------------------------------------------------ */
/* sheets                                                            */
/* ------------------------------------------------------------------ */

function openSheet(inner) {
  const sheet = $("#sheet");
  sheet.innerHTML = '<div class="sheet-grip"></div>' + inner;
  sheet.classList.add("open");
  $("#backdrop").classList.add("open");
  document.body.style.overflow = "hidden";
  const first = sheet.querySelector("input, select, textarea");
  if (first && window.innerWidth > 940) {
    setTimeout(() => first.focus({ preventScroll: true }), 120);
  }
}

function closeSheet() {
  $("#sheet").classList.remove("open");
  $("#backdrop").classList.remove("open");
  document.body.style.overflow = "";
}

function sheetHead(title) {
  return '<div class="sheet-head"><h2>' + esc(title) + '</h2>' +
    '<button class="close" data-action="close-sheet" aria-label="Закрыть">' + ICON.x + '</button></div>' +
    '<div class="sheet-body">';
}

const SHEET_END = "</div>";

/* ---------- palette ---------- */

function paletteSheet() {
  const theme = data.settings.theme || "system";
  const accent = data.settings.accent || "bk";
  const themes = [["light", "Светлая", ICON.sun], ["dark", "Тёмная", ICON.moon], ["system", "Как в системе", ICON.monitor]];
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
    '<div class="hint">Тема и акцент сохраняются на этом устройстве. «Как в системе» переключает светлое и тёмное оформление вместе с телефоном.</div>' +
    SHEET_END);
}

/* ---------- shift form ---------- */

function shiftSheet(dateKeyValue, shift) {
  const date = shift ? shift.date : (dateKeyValue || state.selDate);
  const start = shift ? shift.start : "09:00";
  const end = shift ? shift.end : "18:00";
  openSheet(sheetHead(shift ? "Изменить смену" : "Новая смена") +
    '<form data-form="shift" data-id="' + (shift ? shift.id : "") + '" class="sheet-body">' +
    '<label class="field"><span>Дата</span><input type="date" name="date" id="sf-date" value="' + date + '" required></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Начало</span><input type="time" name="start" id="sf-start" value="' + start + '" required></label>' +
    '<label class="field"><span>Конец</span><input type="time" name="end" id="sf-end" value="' + end + '" required></label>' +
    '</div>' +
    '<div class="preview" id="sf-preview"></div>' +
    '<div class="hint">Перерыв и обеды считаются автоматически по правилам BK: от 2 ч 15 мин — 15 минут, от 4 ч 30 мин и 8 ч 30 мин — 30 минут и один обед, от 10 ч 30 мин — 30 минут и два обеда.</div>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' ' + (shift ? "Сохранить изменения" : "Добавить смену") + '</button>' +
    (shift ? '<button class="btn danger block" type="button" data-action="del-shift" data-id="' + shift.id + '">' + ICON.trash + ' Удалить смену</button>' : "") +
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
  const rate = rateFor(date);
  const c = calcShift(start, end, rate, date);
  box.innerHTML =
    '<div><div class="k">На работе</div><div class="v">' + hours(c.totalMins) + '</div></div>' +
    '<div><div class="k">Перерыв</div><div class="v">' + c.deductMins + ' мин</div></div>' +
    '<div><div class="k">Оплачено</div><div class="v">' + hours(c.paidMins) + '</div></div>' +
    '<div><div class="k">Обеды</div><div class="v">' + c.lunches + (c.lunches === 1 ? " обед" : " обеда") + '</div></div>' +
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
  const rate = rateFor(date);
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
  state.selDate = key;
  const list = shiftsOn(key);
  const plans = plansOn(key);
  const total = list.reduce((s, x) => s + Number(x.pay || 0), 0);
  openSheet(sheetHead(dateTitleFull(key)) +
    (list.length ? '<div class="rows">' + list.map((s) =>
      '<button class="row click" data-action="edit-shift" data-id="' + s.id + '">' +
      '<span class="ico">' + ICON.clock + '</span>' +
      '<span><span style="display:block;font-weight:650;font-size:14px">' + s.start + ' — ' + s.end + '</span>' +
      '<span class="hint">' + hoursShort(s.paidMins) + ' · обед ' + s.deductMins + ' мин</span></span>' +
      '<span class="val">' + money(s.pay) + '</span></button>').join("") + '</div>' : '<div class="empty">Смен нет</div>') +
    (plans.length ? '<div class="list">' + plans.map((p) =>
      '<div class="item"><div class="main"><div class="t1">' + p.start + ' — ' + p.end + ' · план</div>' +
      '<div class="t2">' + (p.name ? esc(p.name) : "Запланированная смена") + '</div></div>' +
      '<button class="btn sm" data-action="start-plan" data-id="' + p.id + '">Начать</button>' +
      '<button class="trash" data-action="del-plan" data-id="' + p.id + '">' + ICON.trash + '</button></div>').join("") + '</div>' : "") +
    (list.length ? '<div class="sum-line"><span>Итого за день</span><strong>' + money(total) + '</strong></div>' : "") +
    '<div class="btn-row">' +
    '<button class="btn primary" style="flex:1" data-action="add-shift" data-date="' + key + '">' + ICON.plus + ' Добавить смену</button>' +
    '<button class="btn" data-action="plan-sheet" data-date="' + key + '">Запланировать</button>' +
    '</div>' + SHEET_END);
}

/* ---------- timer ---------- */

function timerNewSheet() {
  const now = new Date();
  const start = pad(now.getHours()) + ":" + pad(Math.floor(now.getMinutes() / 5) * 5);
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
  const rate = rateFor(t.date);
  const c = calcShift(t.start, t.end, rate, t.date);
  const now = new Date();
  const nowTime = pad(now.getHours()) + ":" + pad(now.getMinutes());
  const elapsed = Math.min(durationMins(t.start, t.end), Math.max(0, durationMins(t.start, nowTime)));
  const earned = calcShift(t.start, nowTime, rate, t.date).pay;
  openSheet(sheetHead("Смена идёт") +
    '<div style="text-align:center;padding:6px 0 14px">' +
    '<div class="hero-label">Заработано сейчас</div>' +
    '<div class="hero-sum" style="font-size:40px">' + moneyShort(earned) + '<span class="unit">₽</span></div>' +
    '<div class="hint" style="margin-top:6px">из ' + money(c.pay) + ' за смену</div>' +
    '</div>' +
    '<div class="bar"><i style="width:' + Math.round((elapsed / Math.max(1, c.totalMins)) * 100) + '%"></i></div>' +
    '<div class="rows" style="margin-top:8px">' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Начало</span><span class="val">' + t.start + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.clock + '</span><span class="lbl">Конец по графику</span><span class="val">' + t.end + '</span></div>' +
    '<div class="row"><span class="ico">' + ICON.wallet + '</span><span class="lbl">Ставка</span><span class="val">' + rate + ' ₽/ч</span></div>' +
    '<div class="row"><span class="ico">' + ICON.utensils + '</span><span class="lbl">Обеды</span><span class="val">' + c.lunches + '</span></div>' +
    '</div>' +
    '<button class="btn primary block" data-action="timer-finish">' + ICON.stop + ' Завершить досрочно</button>' +
    '<button class="btn ghost block" data-action="timer-cancel">Отменить таймер</button>' +
    SHEET_END);
}

function startTimer({ date, start, end, planId }) {
  if (data.timer) {
    toast("Таймер уже запущен");
    return;
  }
  data.timer = { id: uid(), date, start, end, rate: rateFor(date), planId: planId || null, createdAt: new Date().toISOString() };
  saveAll();
  closeSheet();
  renderAll();
  toast("Таймер запущен · завершится в " + end);
}

function timerEndDate(t) {
  const base = parseDay(t.date);
  const [sh, sm] = String(t.start).split(":").map(Number);
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate(), sh, sm, 0, 0);
  return new Date(date.getTime() + durationMins(t.start, t.end) * 60000);
}

function finishTimer(endTime, auto) {
  const t = data.timer;
  if (!t) return;
  const end = endTime || t.end;
  const rate = rateFor(t.date);
  const calc = calcShift(t.start, end, rate, t.date);
  data.shifts.push({ id: uid(), date: t.date, start: t.start, end, rate, ...calc });
  data.plans = data.plans.filter((p) => p.id !== t.planId);
  data.timer = null;
  sortShifts();
  state.selDate = t.date;
  saveAll();
  closeSheet();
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
    '<div class="list">' + list.map((r) => '<div class="item"><div class="main"><div class="t1">' + r.rate + ' ₽/ч</div>' +
      '<div class="t2">с ' + dateTitleFull(r.date) + '</div></div>' +
      (data.rates.length > 1 ? '<button class="trash" data-action="del-rate" data-date="' + r.date + '">' + ICON.trash + '</button>' : '') +
      '</div>').join("") + '</div>' +
    '<div class="hint">Смены уже посчитаны по ставке, которая действовала на их дату. Новая ставка применится к новым сменам.</div>' +
    SHEET_END);
}

/* ---------- goal ---------- */

function goalSheet() {
  openSheet(sheetHead("Цель на месяц") +
    '<form data-form="goal" class="sheet-body">' +
    '<label class="field"><span>Сумма, ₽</span><input type="number" name="goal" min="0" step="500" value="' + (data.settings.goal || "") + '" placeholder="50000"></label>' +
    '<div class="hint">Прогресс показывается на главном экране. Ноль или пустое поле убирает цель.</div>' +
    '<button class="btn primary block" type="submit">' + ICON.check + ' Сохранить</button>' +
    '</form>' + SHEET_END);
}

/* ---------- night ---------- */

function nightSheet() {
  const n = data.settings.night;
  openSheet(sheetHead("Ночные часы") +
    '<form data-form="night" class="sheet-body">' +
    '<div class="row"><span class="lbl">Учитывать надбавку</span><button type="button" class="switch ' + (n.enabled ? "on" : "") + '" data-action="toggle-night" id="night-switch"></button></div>' +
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

/* ---------- templates + quick fill ---------- */

function templatesSheet() {
  openSheet(sheetHead("Шаблоны смен") +
    '<div class="list">' + (data.templates.length ? data.templates.map((t) =>
      '<div class="item"><div class="main"><div class="t1">' + esc(t.name || "Смена") + '</div>' +
      '<div class="t2">' + t.start + ' — ' + t.end + '</div></div>' +
      '<button class="btn sm" data-action="quick-with" data-id="' + t.id + '">Применить</button>' +
      '<button class="trash" data-action="del-template" data-id="' + t.id + '">' + ICON.trash + '</button></div>').join("")
      : '<div class="empty">Шаблонов пока нет</div>') + '</div>' +
    '<form data-form="template" class="sheet-body" style="margin-top:6px">' +
    '<label class="field"><span>Название</span><input type="text" name="name" maxlength="24" placeholder="Дневная"></label>' +
    '<div class="grid-2">' +
    '<label class="field"><span>Начало</span><input type="time" name="start" value="09:00" required></label>' +
    '<label class="field"><span>Конец</span><input type="time" name="end" value="18:00" required></label>' +
    '</div>' +
    '<button class="btn block" type="submit">' + ICON.plus + ' Добавить шаблон</button>' +
    '</form>' + SHEET_END);
}

function quickSheet(preselect) {
  if (preselect) state.quick.template = preselect;
  const m = state.quick.month;
  const mk = monthOf(m);
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const shift = (first.getDay() + 6) % 7;
  let grid = "";
  for (let i = 0; i < shift; i += 1) grid += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= daysInMonth; d += 1) {
    const key = dayKey(new Date(m.getFullYear(), m.getMonth(), d));
    const on = state.quick.dates.has(key);
    grid += '<button type="button" class="cal-cell has' + (on ? " selected" : "") + '" data-action="quick-date" data-date="' + key + '" style="min-height:40px">' +
      '<span class="d">' + d + '</span></button>';
  }
  openSheet(sheetHead("Быстрое заполнение") +
    '<div class="field"><span>Шаблон</span><select id="quick-template">' +
    (data.templates.length ? data.templates.map((t) =>
      '<option value="' + t.id + '"' + (t.id === state.quick.template ? " selected" : "") + '>' + esc(t.name || "Смена") + ' · ' + t.start + '—' + t.end + '</option>').join("")
      : '<option value="">Сначала создай шаблон</option>') + '</select></div>' +
    '<div class="seg">' + [[ "plan", "Планы"], ["shift", "Смены"]].map((x) =>
      '<button type="button" data-action="quick-mode" data-mode="' + x[0] + '" class="' + (state.quick.mode === x[0] ? "active" : "") + '">' + x[1] + '</button>').join("") + '</div>' +
    '<div class="month-head"><button type="button" class="nav-arrow" data-action="quick-month" data-dir="-1">' + ICON.left + '</button>' +
    '<div class="month-title" style="font-size:17px">' + monthTitle(mk) + '</div>' +
    '<button type="button" class="nav-arrow" data-action="quick-month" data-dir="1">' + ICON.right + '</button></div>' +
    '<div class="weekdays">' + WEEKDAYS.map((d) => '<span>' + d + '</span>').join("") + '</div>' +
    '<div class="cal">' + grid + '</div>' +
    '<div class="hint">Выбрано: ' + state.quick.dates.size + '. ' + (state.quick.mode === "plan" ? "Планы не входят в заработок — их можно запустить таймером." : "Смены сразу попадут в заработок.") + '</div>' +
    '<button class="btn primary block" data-action="quick-apply">' + ICON.check + ' Применить</button>' +
    SHEET_END);
}

/* ---------- backup ---------- */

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
  const out = [];
  const now = new Date();
  for (let i = -12; i < 12; i += 1) {
    const d = addMonths(now, i);
    const mk = monthOf(d);
    out.push('<option value="' + mk + '"' + (mk === selected ? " selected" : "") + '>' + monthTitle(mk) + '</option>');
  }
  return out.join("");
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
      renderShifts();
      daySheet(key);
      break;
    }
    case "add-shift":
      shiftSheet(target.dataset.date || dayKey(new Date()), null);
      break;
    case "edit-shift": {
      const shift = shiftById(target.dataset.id);
      if (shift) shiftSheet(shift.date, shift);
      break;
    }
    case "day-total": {
      const key = target.dataset.date;
      const total = shiftsOn(key).reduce((s, x) => s + Number(x.pay || 0), 0);
      toast("За день: " + money(total));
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
      const now = new Date();
      const nowTime = pad(now.getHours()) + ":" + pad(now.getMinutes());
      const elapsed = durationMins(t.start, nowTime);
      if (durationMins(t.start, t.end) > 0 && elapsed < 1) {
        toast("Смена ещё не началась");
        break;
      }
      const use = Math.min(elapsed, durationMins(t.start, t.end));
      finishTimer(minutesToTime(t.start, use), false);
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
    case "goal-sheet":
      goalSheet();
      break;
    case "night-sheet":
      nightSheet();
      break;
    case "toggle-night":
      target.classList.toggle("on");
      $("#night-enabled").value = target.classList.contains("on") ? "1" : "";
      break;
    case "templates-sheet":
      templatesSheet();
      break;
    case "del-template":
      data.templates = data.templates.filter((t) => t.id !== target.dataset.id);
      saveAll();
      templatesSheet();
      renderAll();
      break;
    case "quick-sheet":
      quickSheet();
      break;
    case "quick-with":
      quickSheet(target.dataset.id);
      break;
    case "quick-date": {
      const key = target.dataset.date;
      if (state.quick.dates.has(key)) state.quick.dates.delete(key);
      else state.quick.dates.add(key);
      quickSheet();
      break;
    }
    case "quick-month":
      state.quick.month = addMonths(state.quick.month, Number(target.dataset.dir) || 0);
      quickSheet();
      break;
    case "quick-mode":
      state.quick.mode = target.dataset.mode;
      quickSheet();
      break;
    case "quick-apply": {
      const select = $("#quick-template");
      const tpl = data.templates.find((t) => t.id === (select ? select.value : ""));
      if (!tpl) {
        toast("Сначала создай шаблон");
        break;
      }
      if (!state.quick.dates.size) {
        toast("Выбери хотя бы одну дату");
        break;
      }
      let added = 0;
      [...state.quick.dates].sort().forEach((key) => {
        if (state.quick.mode === "plan") {
          data.plans.push({ id: uid(), date: key, start: tpl.start, end: tpl.end, name: tpl.name || "Смена" });
        } else {
          const rate = rateFor(key);
          data.shifts.push({ id: uid(), date: key, start: tpl.start, end: tpl.end, rate, ...calcShift(tpl.start, tpl.end, rate, key) });
        }
        added += 1;
      });
      sortShifts();
      saveAll();
      closeSheet();
      renderAll();
      toast("Добавлено: " + added + (state.quick.mode === "plan" ? " план(ов)" : " смен"));
      break;
    }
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
        importPayload(JSON.parse(raw));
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
        .then(() => toast("Вход выполнен"))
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
    case "del-adjust":
      data.adjustments = data.adjustments.filter((a) => a.id !== target.dataset.id);
      saveAll();
      renderAll();
      toast("Запись удалена");
      break;
    case "del-rate": {
      if (data.rates.length <= 1) {
        toast("Последнюю ставку удалить нельзя");
        break;
      }
      data.rates = data.rates.filter((r) => String(r.date) !== String(target.dataset.date));
      write(KEY.rates, data.rates);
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

  if (kind === "goal") {
    data.settings.goal = Math.max(0, Number(form.goal.value) || 0);
    saveAll();
    closeSheet();
    renderAll();
    toast(data.settings.goal ? "Цель: " + money(data.settings.goal) : "Цель убрана");
    return;
  }

  if (kind === "night") {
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

  if (kind === "template") {
    data.templates.push({
      id: uid(),
      name: form.name.value.trim() || "Смена",
      start: form.start.value,
      end: form.end.value,
    });
    saveAll();
    templatesSheet();
    renderAll();
    toast("Шаблон добавлен");
    return;
  }

  if (kind === "adjust") {
    const amount = Number(form.amount.value);
    if (!amount) return;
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
  if (event.target.id === "cmp-a" || event.target.id === "cmp-b") renderMonthCompare();
  if (event.target.id === "import-file" && event.target.files && event.target.files[0]) {
    const file = event.target.files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const area = $("#import-text");
      if (area) area.value = String(reader.result || "");
    };
    reader.readAsText(file);
  }
  if (event.target.id === "quick-template") state.quick.template = event.target.value;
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
  renderTimerBar();
  if (t) {
    const rate = rateFor(t.date);
    const now = new Date();
    const nowTime = pad(now.getHours()) + ":" + pad(now.getMinutes());
    const earned = calcShift(t.start, nowTime, rate, t.date).pay;
    const slot = $("#timer-slot");
    if (slot) {
      const earn = slot.querySelector(".timer-earn");
      const clock = slot.querySelector("#timer-clock");
      const total = calcShift(t.start, t.end, rate, t.date).pay;
      if (earn) earn.innerHTML = money(earned) + "<br><span>из " + money(total) + "</span>";
      if (clock) clock.textContent = hoursShort(Math.min(durationMins(t.start, t.end), durationMins(t.start, nowTime))) + " · до " + t.end;
    }
  }
}

/* ------------------------------------------------------------------ */
/* init                                                              */
/* ------------------------------------------------------------------ */

function init() {
  loadAll();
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
  });

  initSwipe();

  cloud.init({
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

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

function initSwipe() {
  let startX = 0;
  let startY = 0;
  document.addEventListener("touchstart", (e) => {
    const cal = e.target.closest("#cal");
    if (!cal) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const cal = e.target.closest("#cal");
    if (!cal || !startX) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    startX = 0;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
    state.month = addMonths(state.month, dx < 0 ? 1 : -1);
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
  timerEndDate,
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
