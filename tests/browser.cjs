const {chromium}=require("playwright"),assert=require("node:assert/strict");
const url='http://127.0.0.1:3962/';
const file=url+"BK-Shift.html";
const errors=[];
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
for (const root of [file,url]){
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:390,height:844},hasTouch:true, reducedMotion:'reduce'});
const p=await ctx.newPage();
p.setDefaultTimeout(2800);
p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
p.on('request',r=>{if(!r.url().startsWith(root)&&!r.url().startsWith("data:")) errors.push('external: '+r.url())})
p.on('dialog',d=>d.accept());
await p.clock.setFixedTime(new Date('2026-12-22T13:15:00+03:00'));
await p.goto(root);
const click=sel=>p.click(sel),act=a=>click('[data-action="'+a+'"]:visible'),tab=a=>click('[data-nav="'+a+'"]'),submit=()=>click('button[type="submit"]:visible'),close=()=>p.keyboard.press("Escape"),input=(key,val)=>p.fill('[name="'+key+'"]:visible',val);
const storage=key=>p.evaluate(k=>JSON.parse(localStorage.getItem('bk_'+k)),key);
await p.waitForSelector('.earning');
await click('.fab');
await input("date","2026-12-15");
await submit();
assert.equal((await storage("shifts"))[0].pay,2040);
await click('[data-date="2026-12-15"].cal-cell');
await act('edit-shift');
await input('end','19:30');
await submit();
assert.equal((await storage("shifts"))[0].pay,2400);
await click('[data-date="2026-12-15"].cal-cell');
await act('edit-shift');await act('del-shift');
assert.equal((await storage('shifts')).length,0);
await act('toast-act');
assert.equal((await storage('shifts')).length,1);
await click('[data-date="2026-12-24"].cal-cell');await act('plan-sheet');
await input('name','Вечер');await submit();
assert.equal((await storage("plans"))[0].name,"Вечер");
await click('[data-date="2026-12-24"].cal-cell');await act('start-plan');
assert.equal((await storage('timer')).date,'2026-12-24');
await p.reload();await act("timer-sheet");
await act("timer-cancel");
await act("timer-new");await input('start','09:00');await input('end','18:00');await submit();
await act('timer-sheet');await act('timer-finish');
assert.equal((await storage('shifts')).at(-1).pay,960);
await tab('report');
await click('[data-period="week"]');await act('report-shift');
await click('[data-period="all"]');
assert.equal(await p.locator('#screen-report .item').count(),2);
await tab("pay");await act("payment-sheet");await input("amount","1000");await submit();
assert.equal((await storage('paydays'))[0].amount,1000);
await act("adjust-sheet");await input('amount','420');await click('#adj-fine');await submit();
assert.equal((await storage('adjustments'))[0].type,'fine');
await act('del-adjust');await act("toast-act");
assert.equal((await storage('adjustments')).length,1);
await click('[data-view="history"]');await act('del-payment');await act('toast-act');
await tab('profile');await act('name-sheet');await input('name','Тест');await submit();
assert.equal((await storage('settings')).name,'Тест');
await act('rate-sheet');await input('rate','275');await submit();await close();
assert.equal((await storage('rates')).at(-1).rate,275);
await act('night-sheet');await act('toggle-night');await submit();
assert.equal((await storage('settings')).night.enabled,true);
await act('palette-sheet');await click('button[data-accent="purple"]');await click('button[data-theme="dark"]');await close();
await p.reload(); await tab('profile');await act('backup-sheet');
const dl=p.waitForEvent('download');await act('export-file');const result=await dl;
const path=await result.path();
const dump=JSON.parse(require('fs').readFileSync(path));
assert.equal(dump.settings.name,'Тест');
await p.setInputFiles('#import-file',{name:'data.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(dump))});
await p.waitForFunction(()=>document.querySelector('#import-text').value.length>0);
await act('import-run');
assert.equal((await storage('settings')).accent,'purple');
assert.equal((await storage('shifts')).length,2);
await tab("shifts");
await p.clock.setFixedTime(new Date('2026-12-22T13:20:00+03:00'));
await act('timer-new');await input('start','11:30');await input('end','14:00');await submit();
await p.clock.setFixedTime(new Date('2026-12-22T14:15:00+03:00'));
await p.reload();await p.waitForSelector('.timer-bar');
assert.equal(await storage('timer'),null);
assert.equal((await storage('shifts')).length,3);
console.log('PASS',root,'CRUD, timer, plan, auto-finish, adjustments, settings, JSON roundtrip');
for(const w of [320,375,390,430,768,850,1024,1061,1280]){
 await p.setViewportSize({width:w,height:820});
 for (const screen of ['shifts','pay','report','profile']) {
 await tab(screen);
 const widths=await p.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth]);
 assert.ok(widths[1]<=widths[0],screen+' '+w+' '+widths);
 }
}
console.log("PASS widths");
if(root===url){
await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await p.reload();
await ctx.setOffline(true);
await p.reload();
await p.waitForSelector('.screen.active .card');await tab("shifts");
assert.ok(await p.isVisible(".earning"));console.log("PASS offline reload")
}
await ctx.close()
}
console.log(errors);
assert.equal(errors.length,0);
} finally {await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
