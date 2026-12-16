// Минимальный DOM-стенд: проверяет, что рендеринг разделов не падает и выдаёт ожидаемый HTML.
import assert from "node:assert/strict";

const store = new Map();

class El {
  constructor(sel) {
    this.sel = sel;
    this.innerHTML = "";
    this.textContent = "";
    this.dataset = {};
    this.classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener() {}
  setAttribute() {}
}

const elements = new Map();
const get = (sel) => {
  if (!elements.has(sel)) elements.set(sel, new El(sel));
  return elements.get(sel);
};

globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

globalThis.document = {
  readyState: "loading",
  documentElement: { dataset: {} },
  querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? null : get(sel)),
  querySelectorAll: () => [],
  addEventListener: () => {},
  createElement: () => new El("created"),
  body: { appendChild() {}, removeChild() {}, style: {} },
};

globalThis.window = {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  scrollTo() {},
};
globalThis.location = { hash: "", protocol: "http:", hostname: "localhost" };
globalThis.history = { replaceState() {} };
Object.defineProperty(globalThis, "navigator", { value: { clipboard: null }, configurable: true });

const app = await import("../assets/js/app.js");

const day = (n) => "2026-12-" + String(n).padStart(2, "0");
store.set("bk_rates", JSON.stringify([{ date: "2020-01-01", rate: 240 }]));
store.set("bk_shifts", JSON.stringify([
  { date: day(1), start: "09:00", end: "18:00", rate: 240 },
  { date: day(2), start: "15:00", end: "01:30", rate: 240 },
  { date: day(4), start: "10:00", end: "12:15", rate: 240 },
]));
store.set("bk_paydays", JSON.stringify([
  { date: "2026-12-10", month: "2026-12", amount: 10000, note: "аванс" },
]));
store.set("bk_adjustments", JSON.stringify([
  { month: "2026-12", type: "bonus", amount: 2000, note: "премия" },
  { month: "2026-12", type: "fine", amount: 500, note: "штраф" },
]));
store.set("bk_settings", JSON.stringify({ theme: "dark", accent: "bk", goal: 50000, night: { enabled: true, from: "22:00", to: "06:00", percent: 20 } }));

function check(name, fn) {
  try {
    fn();
    console.log("PASS", name);
  } catch (err) {
    console.log("FAIL", name, "-", err && err.message);
    process.exitCode = 1;
  }
}

check("load", () => {
  app.loadAll();
  app.state.month = new Date(2026, 11, 1);
  assert.equal(app.data.shifts.length, 3);
});

check("rules", () => {
  const c = app.calcShift("09:00", "18:00", 240, "2026-12-01");
  assert.equal(c.totalMins, 540);
  assert.equal(c.deductMins, 30);
  assert.equal(c.lunches, 1);
  assert.equal(c.paidMins, 510);
  assert.equal(c.pay, 2040);

  const short = app.calcShift("10:00", "12:15", 240, "2026-12-04");
  assert.equal(short.deductMins, 15);
  assert.equal(short.lunches, 0);
  assert.equal(short.pay, 480);

  const long = app.calcShift("09:00", "19:45", 240, "2026-12-05");
  assert.equal(long.deductMins, 30);
  assert.equal(long.lunches, 2);

  const night = app.calcShift("15:00", "01:30", 240, "2026-12-02");
  assert.equal(night.totalMins, 630);
  assert.equal(night.deductMins, 30);
  assert.equal(night.lunches, 2);
  assert.equal(night.nightMins, 210);
  assert.equal(night.pay, 2400 + 168);
});

check("month stats", () => {
  const st = app.monthStats("2026-12");
  assert.equal(st.count, 3);
  assert.equal(st.pay, 2040 + 2568 + 480);
  assert.equal(st.bonus, 2000);
  assert.equal(st.fine, 500);
  assert.equal(st.received, 10000);
  assert.equal(st.earned, st.pay + 1500);
});

check("render shifts", () => {
  app.renderShifts();
  const html = elements.get("#screen-shifts").innerHTML;
  assert.ok(html.includes("Итоги месяца"), "нет итогов");
  assert.ok(html.includes("Цель на месяц") || html.includes("До цели"), "нет цели");
  assert.ok(html.includes("cal-cell has"), "нет календарных ячеек");
});

check("render report", () => {
  app.renderReport();
  const html = elements.get("#screen-report").innerHTML;
  assert.ok(html.includes("Накопление заработка"), "нет графика");
  assert.ok(html.includes("История смен"), "нет истории");
});

check("render pay", () => {
  app.renderPay();
  const html = elements.get("#screen-pay").innerHTML;
  assert.ok(html.includes("Итого за месяц"), "нет итога");
  assert.ok(html.includes("Премия"), "нет премии");
  assert.ok(html.includes("10 000"), "нет выплаты");
});

check("render profile", () => {
  app.renderProfile();
  const html = elements.get("#screen-profile").innerHTML;
  assert.ok(html.includes("Ставка"), "нет ставки");
  assert.ok(html.includes("old.html"), "нет ссылки на старую версию");
});

check("import/export", () => {
  const dump = app.exportPayload();
  assert.equal(dump.shifts.length, 3);
  app.importPayload(dump);
  assert.equal(app.data.shifts.length, 3);
});

check("timer cycle", () => {
  app.startTimer({ date: "2026-12-16", start: "09:00", end: "18:00" });
  assert.ok(app.data.timer, "таймер не запустился");
  const end = app.timerEndDate(app.data.timer);
  assert.equal(end.getHours(), 18);
  assert.equal(end.getDate(), 16);
  app.finishTimer("13:00", false);
  assert.equal(app.data.timer, null, "таймер не сброшен");
  const last = app.data.shifts[app.data.shifts.length - 1];
  assert.equal(last.end, "13:00");
  assert.equal(last.totalMins, 240);
  assert.equal(last.deductMins, 15);
  assert.equal(last.pay, 900);
});

check("overnight timer", () => {
  app.startTimer({ date: "2026-12-17", start: "22:00", end: "02:00" });
  const end = app.timerEndDate(app.data.timer);
  assert.equal(end.getDate(), 18, "смена через полночь должна заканчиваться на следующий день");
  app.finishTimer("02:00", true);
  const last = app.data.shifts[app.data.shifts.length - 1];
  assert.equal(last.totalMins, 240);
});

check("adjustments per month", () => {
  const st = app.monthStats("2026-12");
  assert.equal(st.earned, st.pay + 2000 - 500);
  const other = app.monthStats("2026-11");
  assert.equal(other.bonus, 0);
});
