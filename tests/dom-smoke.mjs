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
  app.state.pay.month = "2026-12";
  app.state.report.anchor = app.state.month;
  app.state.selDate = day(1);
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
  assert.ok(html.includes("Заработано за месяц"), "нет итогов");
  assert.doesNotMatch(html, /Цель на месяц|До цели|goal-sheet/);
  assert.match(elements.get("#timer-slot").innerHTML,/Таймер смены/);
  assert.ok(html.includes("cal-cell has"), "нет календарных ячеек");
});

check("render report", () => {
  app.renderReport();
  const html = elements.get("#screen-report").innerHTML;
  assert.doesNotMatch(html, /Накопление заработка|Сравнить два месяца|cmp-a|chart/);
  assert.match(html,/Средняя смена/);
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
  assert.doesNotMatch(html, /Шаблон|Быстрое заполнение|Цель на месяц/);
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

check("timer waits for planned start and uses saved rate", () => {
  const timer = { date: day(19), start:"22:00", end:"02:00", rate:300 };
  const waiting = app.timerProgress(timer, new Date(2026,11,19,21,59));
  assert.equal(waiting.notStarted,true);
  assert.equal(waiting.earned,0);
  const mid = app.timerProgress(timer, new Date(2026,11,20,0,0));
  assert.equal(mid.earned,720);
  assert.equal(mid.pct,50);
  assert.equal(mid.elapsed,120);
  const late = app.timerProgress(timer, new Date(2026,11,20,2,35));
  assert.equal(late.pct,100);
  assert.equal(late.earned,late.expected.pay);
});

check("import applies rates and settings before shifts", () => {
  app.importPayload({shifts:[{date:day(4),start:"21:00",end:"23:00"}],
    rates:[{date:day(7),rate:340},{date:day(1),rate:260}],
    settings:{night:{enabled:true,from:"22:00",to:"06:00",percent:50}},
    templates:[{name:"Старая",start:"10:00",end:"16:00"}]});
  assert.equal(app.data.shifts[0].pay,650);
  assert.equal(app.data.shifts[0].rate,260);
  assert.equal(app.exportPayload().templates[0].name,"Старая");
});

check("bad import is rejected before mutation", () => {
  const saved = JSON.stringify(app.data);
  assert.throws(()=>app.importPayload({shifts:[{date:"2026-02-31", start:"10:00",end:"12:00"}],settings:{theme:"light"}}));
  assert.throws(()=>app.importPayload({paydays:[{date:day(1),amount:"invalid"}]}));
  assert.equal(JSON.stringify(app.data),saved);
});

check("legacy backup, paid breaks and overnight shifts", () => {
  app.importPayload({shifts:[{date:day(1),start:"10:00",end:"14:30",rate:240}],
    rates:[{date:day(1),rate:300}],paydays:[{date:day(4),amount:800}]});
  assert.equal(app.data.shifts[0].pay,960);
  assert.equal(app.monthStats("2026-12").received,800);
  for (const [end,deduct,lunches] of [
    ["12:14",0,0],["12:15",15,0],["14:29",15,0],["14:30",30,1],
    ["18:30",30,1],["20:29",30,1],["20:30",30,2]
  ]) {
    const shift=app.calcShift("10:00",end,240,day(3));
    assert.deepEqual([shift.deductMins,shift.lunches],[deduct,lunches]);
  }
});

check("timer survives reload without duplicating a shift", () => {
  app.startTimer({date:day(28),start:"22:00",end:"06:00"});
  const before = app.exportPayload();
  app.data.timer=null;
  app.loadAll();
  assert.equal(app.data.timer.id,before.timer.id);
  const count=app.data.shifts.length;
  app.finishTimer("06:00",true);
  app.finishTimer("06:00",true);
  assert.equal(app.data.shifts.length,count+1);
});
