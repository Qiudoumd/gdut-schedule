import {mergeAcademicRows,cetHistory,studyPlans} from "../app/src/academic.js";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { normalizeCourses,escapeHtml } from "../app/src/schedule.js";

const source = readFileSync(new URL("../app/src/app.js", import.meta.url), "utf8");
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return source.slice(a,b);
}
function fixture() {
  const state = {
    semester: "202601", schoolCourses: [{name:"旧课"}], officialExams:["旧考试"],
    customExams:["自定义"], expandedExamIds:new Set(), hiddenSchoolCourses:["旧隐藏"],
    partnerSchedule:{semester:"202601"}, partnerMode:"compare", dataEpoch:0,
  };
  const ctx = {
    state, STORAGE_KEY:"school",EXAM_STORAGE_KEY:"exam",persistedState:()=>({}),persistedExamState:()=>({}),commitStorageBatch:()=>{},syncFocusSchedule:()=>{},archiveSchedule:()=>{}, manualAnchor:()=>null, finishLoading:()=>{},formatSemesterHeading:String,requestConfirmation:async()=>true,appActions:{beforeSemesterChange:async()=>{}}, SEMESTER:"202602", normalizeCourses, getWeekAnchor:()=>null,
    reconcileHiddenSchoolCourses:()=>({present:[],removed:0}),
    mergeExamLists:(a,b)=>a.concat(b), requestExamsViaBridge:async()=>"新考试",
    consumeExamText:text=>{ state.officialExams=[text]; },
  };
  for(const name of "loadExamState saveExamState renderExams updateScheduleSubTabBadges saveState render setView toast ensureCourseAnchor refreshCourseOccurrences".split(" ")) ctx[name]=()=>{};
  vm.runInNewContext(section("function detachPreviousPartner", "function consumeApiText") +
    section("async function fetchExamsFromWebView", "async function syncExams"), ctx);
  return ctx;
}
const courses = [{kcmc:"新课",zc:1,xq:1,jcdm2:"01"}];
for (const first of ["exam","schedule"]) {
  test("semester change preserves new exams when first response is "+first,async()=>{
    const c=fixture();
    let finish;
    const ready=new Promise(resolve=>{finish=resolve;});
    const sync=c.fetchExamsFromWebView(ready);
    if(first==="exam") await new Promise(resolve=>setImmediate(resolve));
    finish(c.consumeApiPayload([courses,[],1]));
    await sync;
    assert.equal(c.state.officialExams[0],"新考试");
    assert.equal(c.state.customExams[0],"自定义");
    assert.equal(c.state.partnerSchedule,null);
    assert.equal(c.state.partnerMode,"me");
    assert.equal(c.state.semester,"202602");
  });
}
test("empty next semester keeps previous schedule, exams and sharing",async()=>{
  const c=fixture();
  const ready=Promise.resolve(c.consumeApiPayload([[],[],1]));
  await assert.rejects(c.fetchExamsFromWebView(ready),/保留/);
  assert.equal(c.state.schoolCourses[0].name,"旧课");
  assert.equal(c.state.officialExams[0],"旧考试");
  assert.equal(c.state.hiddenSchoolCourses.length,1);
  assert.equal(c.state.partnerMode,"compare");
  assert.equal(c.state.semester,"202601");
});
test("clearing account while exams wait prevents a stale write",async()=>{
  const c=fixture();
  let finish;
  const sync=c.fetchExamsFromWebView(new Promise(resolve=>{finish=resolve;}));
  await new Promise(resolve=>setImmediate(resolve));
  c.state.dataEpoch++;
  c.state.semester="202602";
  c.state.officialExams=[];
  finish();
  await sync;
  assert.equal(c.state.officialExams.length,0);
});

test("取消排课骤减不会写入或清空课表",async()=>{
  const ctx=fixture();
  ctx.state.semester=ctx.SEMESTER;
  ctx.state.schoolCourses=Array(5).fill({name:"保留"});
  ctx.requestConfirmation=async()=>false;
  await assert.rejects(ctx.consumeApiPayload([courses,[],1]),/已保留/);
  assert.equal(ctx.state.schoolCourses.length,5);
});
test("分项比例完整才展示占比",()=>{
 const src=readFileSync(new URL("../app/src/grades-view.js",import.meta.url),"utf8");
 const calc=vm.runInNewContext("("+src.match(/function computeSplitBarPercents[^]*?\n}/)[0]+")");
 for(const [input,output] of [[[1,99],[1,99]],[[.4,.6],[40,60]],[[40,null],[]],[[20,60],[]]])assert.deepEqual(Array.from(calc(input.map(ratio=>({ratio})))),output);
});
test("教务登录联动两项导入，单项失败隔离、离线读取、清理后忽略旧响应",async()=>{
  const store=new Map(),calls=[],bus=new EventTarget();
  const ctx={mergeAcademicRows,window:bus,state:{dataEpoch:1},setTimeout,clearTimeout,
    localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},
    safeStorageSet:(k,v)=>store.set(k,v)};
  bus.GDUTSchedule={openAcademic:(kind,id)=>calls.push({kind,id})};
  const create=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync",ctx);
  const api=create();
  const reply=(i,success)=>bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{
    requestId:calls[i].id,success,message:"失败",text:JSON.stringify({cols:["课程名称"],rows:[["数学"]]})}}));
  assert.match(section("async function login()", "function openSyncUpdateDialog"),/academicSync\.importAll\(\)/);
  api.importAll();
  const c=api.sync("cet"),p=api.sync("plan");
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(calls.map(c=>c.kind),["cet","plan"]);
  reply(1,true);
  assert.equal((await p).value.rows[0][0],"数学");
  reply(0,false);
  assert.equal((await c).error,"失败");
  assert.equal(create().cached("plan").rows[0][0],"数学");
  const again=api.sync("plan");
  await new Promise(r=>setImmediate(r));
  api.reset();reply(2,true);
  assert.equal(await again,null);
  assert.equal(create().cached("plan"),null);
});

test("四、六级分开，按时间倒序，最高分和最近成绩可以不同",()=>{
 const cols=["考试名称","考试时间","总分","听力","阅读","写作和翻译"];
 const rows=[["英语四级","2025年6月","512","180","170","162"],["英语六级","2026-06","439"],["英语四级","2026年6月","460"],["英语四级口试","2025年12月","A"]];
 const t=mergeAcademicRows("cet",null,{cols,owner:"one",rows:[...rows,rows[0]]});
 const four=cetHistory(t,4);
 assert.equal(four.entries.length,3);
 assert.equal(four.best.score,512);
 assert.equal(four.best.parts.length,3);
 assert.equal(four.latest.score,460);
 assert.equal(cetHistory(t,6).best.score,439);
});
test("部分返回保留历史，同场次更正分数，身份变化不混用",()=>{
 const cols=["考试名称","考试时间","总分"];
 const old={cols,owner:"A",rows:[["CET-4","2025-06","450"],["CET-4","2025-12","500"]]};
 for(const owner of ["A","B",""]){
   const t=mergeAcademicRows("cet",old,{cols,owner,rows:[["CET-4","2025-12","510"]]});
   assert.equal(t.rows.length,owner==="A"?2:1);
   assert.equal(cetHistory(t,4).best.score,510);
 }
 assert.equal(cetHistory({cols,rows:[["英语六级","2026年12月","缺考"]]},6).best,null);
});
test("多套计划同课号隔离、重修不重复、替代必须获认定",()=>{
 const table={cols:["培养计划","课程编号","课程名称","学分","替代课程代码","替代认定"],rows:[
 ["主修","a","数学","3"],["主修","a","数学","3"],["辅修","a","数学","3"],
 ["主修","b","信号","2","c","已通过"],["主修","d","英语","4","e","待审"],
 ["主修","x","物理","2"],["主修","y","电路","3"]]};
 const grades=["a","a","c","e","x"].map((courseCode,i)=>({courseCode,planCode:"01",credit:3,score:i===0||i===4?"45":"83"}));
 const [major,minor]=studyPlans(table,grades,[{courseCode:"y",programTrack:"major"}]);
 assert.equal(major.total,14);
 assert.equal(major.done,5);
 assert.equal(minor.done,0);
 assert.deepEqual(major.items.map(x=>x.state),[1,1,3,3,2]);
});
function schoolReader(){
 const java=readFileSync(new URL("../native-android/src/edu/gdut/schedule/MainActivity.java",import.meta.url),"utf8");
 const script=JSON.parse(java.match(/String script = (".*?") \+ \(cet/)[1]);
 const origin="https://jxfw.gdut.edu.cn";
 function doc(rows){
   return {querySelector:()=>null,querySelectorAll:s=>s==="tr"?rows.map(row=>({classList:{contains:()=>false},cells:Object.entries(row).map(([key,textContent])=>({tagName:"TD",getAttribute:k=>k==="aria-describedby"?"grid_"+key:null,textContent}))})):[],body:{appendChild(){}}};
 }
 const context={location:{origin},document:doc([])};
 context.window=context;
 return {context,doc,read:vm.runInNewContext(script,context)};
}
test("学习计划从24条中选培养方案，再读取课程，跳过全校公选",()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xsjxjhxx!xsjxjhList.action";
 c.document=doc([...Array(23).fill({jhlxmc:"公选课计划",jxjhdm:"other"}),{jhlxmc:"培养方案",sydx:"专业",jxjhdm:"a+b"}]);
 const frame={remove(){}};
 c.document.createElement=()=>frame;
 assert.equal(read("plan"),undefined);
 assert.equal(frame.src,"https://jxfw.gdut.edu.cn/xsjxjhxx!jxjhKc.action?jxjhdm=a%2Bb");
 frame.contentWindow={location:{pathname:"/xsjxjhxx!jxjhKc.action"},document:doc(Array.from({length:74},(_,i)=>({kcmc:"课程"+i,kcbh:String(i),xf:"2",xdfsmc:"选修"})))};
 const result=JSON.parse(read("plan"));
 assert.equal(result.rows.length,74);
 assert.equal(result.rows[0][5],"选修");
 assert.equal(result.rows[73][3],"课程73");
 c.location.origin="https://example.org";
 assert.equal(read("plan"),undefined);
});
test("分页等待表格真正翻页，并跳过无关考级记录",()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xskjcjxx!kjcjList.action";
 const grid={grid:{},p:{page:1,lastpage:2,colModel:[{name:"kjkcmc"}]}};
 let target;
 c.jQuery=()=>({trigger:(event,[{page}])=>target=page});
 function show(rows){
   const d=doc(rows);
   c.document={...d,querySelectorAll:s=>s==="table"?[grid]:d.querySelectorAll(s)};
 }
 show([{kjkcmc:"英语四级",kssj:"2025-06",zcj:"480",xm1cj:"160"},{kjkcmc:"计算机二级"}]);
 assert.equal(read("cet"),undefined);
 assert.equal(target,2);
 assert.equal(read("cet"),undefined);
 grid.p.page=2;
 assert.equal(read("cet"),undefined);
 show([{kjkcmc:"英语四级",kssj:"2026-06",zcj:"490"},{kjkcmc:"英语六级",kssj:"2026-12",zcj:"450"}]);
 const result=JSON.parse(read("cet"));
 assert.equal(result.rows.length,3);
 assert.equal(cetHistory(result,4).best.score,490);
 assert.equal(cetHistory(result,6).best.score,450);
});
test("重新认证后，必须由教务确认同一账号才能恢复旧记录",async()=>{
 const store=new Map(),bus=new EventTarget();
 let owner="A",date="2025年6月";
 bus.GDUTSchedule={openAcademic:(kind,requestId)=>queueMicrotask(()=>bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:true,text:JSON.stringify({owner,cols:["考试名称","考试时间","总分"],rows:[["英语四级",date,"498"]]})}})))};
 const ctx={mergeAcademicRows,window:bus,state:{dataEpoch:1},setTimeout,clearTimeout,localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
 await api.sync("cet");
 api.reset(true);
 assert.equal(api.cached("cet"),null);
 date="2025年12月"; await api.sync("cet");
 assert.equal(api.cached("cet").rows.length,2);
 api.reset(true);owner="B";date="2026年6月";await api.sync("cet");
 assert.equal(api.cached("cet").rows.length,1);
 assert.equal(api.isCurrent(1),false);
 api.reset();assert.equal(store.size,0);
 owner="";date="2025年6月";await api.sync("cet");
 date="2026年6月";await api.sync("cet");
 assert.equal(api.cached("cet").rows.length,2);
 api.reset(true);await api.sync("cet");
 assert.equal(api.cached("cet").rows.length,1);
});

test("正式学业菜单支持历次分项、多计划切换、历史周与逐级返回",()=>{
  const node=()=>({dataset:{},firstChild:{replaceChildren(){this.innerHTML=""}},setAttribute(){},classList:{contains:()=>false}});
  let card,modal;
  const label=node(),appActions={};
  const document={body:{append:m=>modal=m},createElement:node,querySelector:s=>s==="#grade-menu"?{append:c=>card=c}:label};
  const data={
    cet:{cols:["考试名称","考试时间","总分","听力"],rows:[["英语四级","2024-12","551","184"],["英语四级","2025-06","522","160"],["英语六级","2026-06","485","157"]]},
    plan:{cols:["培养计划","课程名称","学分","修读状态"],rows:[["主修","数学","4","已修"],["辅修","<课程>","2","在修"]]}
  };
  const ctx={document,appActions,escapeHtml,normalizeCourses,studyPlans,cetHistory,loadGradeState(){},
    academicSync:{cached:k=>data[k],isCurrent:()=>false},state:{semester:"202601"},elements:{gradeMenu:{hidden:true}},
    formatSemesterHeading:x=>x,academicHistory:()=>[{semester:"202502",rawSchoolCourses:[
      {kcmc:"晚课",zc:2,xq:7,jcdm2:"11,12"},{kcmc:"长课",zc:18,xq:1,jcdm2:"01,02,03,04"}]}]};
  vm.runInNewContext(section("function initAcademicFeatures()", "initReleaseNotes();"),ctx);
  function click(id){card.onclick({target:{closest:()=>({dataset:{p:id},closest:selector=>selector===".local-switch" && /^[lfp]\d+$/.test(id)})}});return modal.firstChild.innerHTML;}
  assert.match(click("cet"),/551/);assert.match(click("l0"),/最近一次 522/);
  assert.match(click("l1"),/plan-head.*data-p="close".*485/);assert.match(click("plan"),/数学/);
  assert.match(click("p1"),/&lt;课程&gt;/);assert.match(click("f2"),/2 学分/);
  data.plan.rows=[["主修","数学","4",""]];
  const pending=click("plan");
  assert.match(pending,/plan-head.*学习计划<\/h2><button.*data-p="close"/);
  assert.match(pending,/strong>—<.*暂无成绩.*待修.*plan-courses.*数学/);
  assert.doesNotMatch(pending,/local-progress/);
  data.plan.rows[0][3]="未修";
  assert.match(click("plan"),/strong>0<\/strong>.*按课程统计/);
  ctx.state.creditAudit={totalEarned:78.5,totalReq:156};
  assert.match(click("plan"),/78.5<small> \/ 156.*毕业学分.*local-progress/);
  assert.doesNotMatch(click("p1"),/毕业学分|local-progress/);
  ctx.state.creditAudit=null;
  assert.match(click("terms"),/202502/);assert.match(click("t1"),/plan-head.*data-p="back".*data-p="close".*晚课/);
  assert.match(click("hist18"),/span4/);assert.equal(appActions.academicBack(),true);
  assert.match(modal.firstChild.innerHTML,/学期管理/);assert.equal(appActions.academicBack(),false);
  appActions.resetAcademicDialog(); assert.equal(modal.firstChild.innerHTML,"");
  document.querySelector=()=>null;
  let resume;
  Object.assign(ctx,{toast(){},setTimeout:fn=>resume=fn,detectDefaultSemester:()=>"202602"});
  ctx.academicSync.isCurrent=()=>true;
  Object.assign(ctx.state,{view:"grades",gradeSyncing:true,grades:[],schoolCourses:[{name:"数学"}]});
  data.plan.rows[0][3]="";
  assert.equal(click("plan"),"");
  ctx.state.gradeSyncing=false;
  resume();
  assert.match(modal.firstChild.innerHTML,/待修 · 1 门/);
  ctx.state.semester="202602";
  assert.match(click("plan"),/在修 · 1 门/);
});

test("无计划标记按编号匹配，缺编号仅接受唯一同名同学分，避免跨专业误算",()=>{
 const table={cols:["计划类型","培养计划","课程编号","课程名称","学分"],rows:[
 ["培养方案","专业","A1","数学","3"],["培养方案","专业","B","英语","2"],
 ["培养方案","专业","C","体育","1"],["辅修","另一专业","D","体育","1"],
 ["培养方案","专业","E","电路","4"]]};
 const grades=[{courseCode:" a1 ",credit:3},{course:"英语",credit:2},{course:"体育",credit:1},
 {course:"电路",courseCode:"F",credit:4}].map(g=>({...g,score:"80"}));
 const [a,b]=studyPlans(table,grades);
 assert.equal(a.done,5);
 assert.equal(b.done,0);
 assert.equal(studyPlans(table,grades.map(g=>({...g,score:"45"})))[0].done,0);
});

test("本学期课表按编号或唯一名称推算，防止主辅修同名、重复周次和已修重复计入",()=>{
 const table={cols:["培养计划","课程编号","课程名称","学分"],rows:[
 ["主修","A","英语","3"],["主修","B","数学（上）","4"],["主修","C","体育","1"],
 ["辅修","D","体育","2"],["主修","E","物理","2"],["主修","F","信号","3"]]};
 const courses=normalizeCourses(["英语","数学(上)","数学(上)","体育","物理","信号"].map((kcmc,i)=>({
 kcmc,zc:i+1,xq:1,jcdm2:"01,02",kcbh:["A","","","","X","F"][i]})));
 const [main,minor]=studyPlans(table,[{courseCode:"A",credit:3,score:"80"}],courses);
 assert.deepEqual(main.items.map(x=>x.state),[1,2,3,3,2]);
 assert.equal(minor.items[0].state,3);
 assert.equal(main.done,3);
 assert.equal(studyPlans(table,[],[{name:"体育",programTrack:"minor"}])[1].items[0].state,2);
});

test("估算分不作已修，同编号主辅修缺少归属不得默认主修",()=>{
 const t={cols:["培养计划","课程编号","课程名称","学分"],rows:[["主修","A","数学","3"],["辅修","A","数学","3"]]};
 const grade={courseCode:"A",credit:3,score:"86",gpa:3.6};
 assert.deepEqual(studyPlans(t,[grade]).map(p=>p.done),[0,0]);
 assert.deepEqual(studyPlans(t,[{...grade,planCode:"02"}]).map(p=>p.done),[0,3]);
 const [plan]=studyPlans(t,[{...grade,planCode:"01",scoreSource:"estimated"}],[{courseCode:"A",programTrack:"major"}]);
 assert.equal(plan.done,0);assert.equal(plan.items[0].state,2);
});
test("跨月恢复时学期与开学基准日一起更新",()=>{
 const core=readFileSync(new URL("../app/src/app-core.js",import.meta.url),"utf8");
 const block=core.slice(core.indexOf("export function detectDefaultSemester"),core.indexOf("\n}",core.indexOf("export function refreshSemester"))+2).replaceAll("export ","");
 const run=vm.runInNewContext(block+"\n(now=>{refreshSemester(now);return [SEMESTER,+SEMESTER_START_MONDAY===+fallbackSemesterStartMonday(SEMESTER)]})");
 for(const [month,term] of [[0,"202601"],[1,"202602"],[7,"202701"]]){
   assert.deepEqual([...run(new Date(2027,month,1))],[term,true]);
 }
});

test("培养方案同步乱序返回、切换账户和静默失败不会污染学分",async()=>{
 const requests=[],state={dataEpoch:1},saved=[];
 const ctx={state,elements:{gradeAuditSyncBtn:{}},appActions:{},localStorage:{removeItem(){}},CREDIT_AUDIT_STORAGE_KEY:"audit",
   safeStorageSet:(k,v)=>saved.push(v),parseCreditAuditResponse:JSON.parse,
   requestCreditAuditViaBridge:()=>new Promise(resolve=>requests.push(resolve))};
 const api=vm.runInNewContext(section("let auditRun=0;","function initPhase4Features()")+"\n({syncCreditAudit,resetCreditAudit})",ctx);
 const sync=()=>api.syncCreditAudit({silent:true});
 const a=sync(),b=sync();
 requests[1]('{"totalReq":150}');await b;
 requests[0]('{"totalReq":180}');await a;
 assert.equal(state.creditAudit.totalReq,150);
 const failed=sync();requests[2]("login");await failed;
 assert.equal(state.creditAudit.totalReq,150);
 const old=sync();api.resetCreditAudit();requests[3]('{"totalReq":163}');await old;
 assert.equal(state.creditAudit,null);assert.equal(saved.length,1);
 assert.equal(ctx.elements.gradeAuditSyncBtn.disabled,false);
});

test("批量写入任一项失败时恢复全部原值",()=>{
 for(let failure=0;failure<3;failure++){
   const store=new Map([["a","before"],["b","old"]]);
   let calls=0;
   const localStorage={getItem:k=>store.get(k)??null,setItem(k,v){if(calls++===failure)throw Error("quota");store.set(k,v)},removeItem:k=>store.delete(k)};
   const apply=vm.runInNewContext(section("function commitStorageBatch","function applyRestoredBackup")+"\ncommitStorageBatch",{localStorage});
   assert.throws(()=>apply([["a","after"],["c","new"],["b","updated"]]),/已恢复/);
   assert.deepEqual(store,new Map([["a","before"],["b","old"]]));
 }
});
test("课表调课、仅考场改变、选修课和同步失败不会误判",()=>{
 const key=vm.runInNewContext(section("function examDiffKey","function gradeDiffKey")+"\nexamDiffKey");
 assert.notEqual(key({location:"教一"}),key({location:"教二"}));
 const t={cols:["培养计划","课程名称","课程性质"],rows:[["主修","英语","必修"],["主修","音乐","选修"]]};
 assert.deepEqual(studyPlans(t)[0].items.map(i=>i.state),[3,4]);
 assert.deepEqual(studyPlans(t,[],[],{unavailable:true})[0].items.map(i=>i.state),[5,4]);
 assert.equal(studyPlans(t,[],[{name:"音乐"}])[0].items[1].state,2);
});
test("组件忽略快照时间戳，内容变化才刷新",()=>{
 let sends=0,t=0,n=0;
 const ctx={buildWidgetSnapshot:()=>({updatedAt:++t,n}),window:{GDUTSchedule:{syncWidgetData:()=>sends++}}};
 const sync=vm.runInNewContext(section("let lastWidgetPayloadJson","let focusSyncTimer")+"\nsyncWidgetSnapshot",ctx);
 sync();sync();n++;sync();assert.equal(sends,2);
});
test("仅完整确认当前日历内容才关闭原生提醒，提交失败可重试",()=>{
 let payload="abc";
 const ctx={state:{calendarSync:{status:{hasPermission:true,syncedTotal:1}},permissionGuide:{deliveryMode:"calendar"}},
     buildCalendarPayloadSnapshot:()=>({payload}),confirmedCalendarPayload:""};
 const check=vm.runInNewContext(section("function isCalendarPrimaryDedupActive","function focusEvents")+"\nisCalendarPrimaryDedupActive",ctx);
 assert.equal(check(),false);ctx.confirmedCalendarPayload=payload;assert.equal(check(),true);
 payload="changed";assert.equal(check(),false);
 let attempts=0,retries=0;
 Object.assign(ctx,{autoCalendarSyncTimer:null,window:{GDUTSchedule:{syncToSystemCalendarAuto(){attempts++;throw Error()}}},
   calendarSubmission:v=>v,retryCalendar:()=>retries++});
 ctx.state.calendarSync.lastKnownSyncedTotal=1;
 const flush=vm.runInNewContext(section("function flushAutoCalendarSync","function scheduleAutoCalendarSync")+"\nflushAutoCalendarSync",ctx);
 flush();flush();assert.deepEqual([attempts,retries],[2,2]);
});
test("大批量提醒按时间保留完整 JSON 前缀，不截断单条记录",()=>{
 const pack=vm.runInNewContext(section("function compactFocusPayload","function flushFocusSchedule")+"\ncompactFocusPayload");
 const events=Array.from({length:3000},(_,id)=>({id,title:"模拟课程".repeat(80)}));
 const json=pack(events);assert.ok(json.length<=460000);
 const parsed=JSON.parse(json);assert.ok(parsed.length>0);assert.deepEqual(parsed,events.slice(0,parsed.length));
});

test("换号隔离官方数据、历史学期与任务，切回原账号可读取原成绩",()=>{
 const store=new Map([["gdut-school-owner-v1","A"],["grades","A grade"],["academic-history-v1","A term"],["tasks","A tasks"]]);
 const state={expandedExamIds:new Set()},noop=()=>{};
 const ctx={state,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  STORAGE_KEY:"courses",GRADE_STORAGE_KEY:"grades",EXAM_STORAGE_KEY:"exams",TASKS_STORAGE_KEY:"tasks",COURSE_NOTES_STORAGE_KEY:"notes",SEMESTER:"202601",
  PARTNER_STORAGE_KEY:"friend",CREDIT_AUDIT_STORAGE_KEY:"audit",appActions:{},calendarToken:0,render:noop,renderGrades:noop,renderTasks:noop,renderExams:noop,
  syncFocusSchedule:noop,refreshCourseOccurrences:noop,loadState:noop,loadGradeState:noop,loadExamState:noop,loadCourseNotesFromStorage:noop,loadTasksFromStorage:noop,loadPartnerScheduleFromStorage:noop,mergeExamLists:noop};
 const change=vm.runInNewContext(section("function commitStorageBatch","function applyRestoredBackup")+section("const profileKey=","async function login()")+"\nisolateSchoolLogin",ctx);
 change("B");assert.equal(store.has("grades"),false);assert.equal(store.has("academic-history-v1"),false);assert.equal(store.has("tasks"),false);
 store.set("grades","B grade");change("A");assert.equal(store.get("grades"),"A grade");assert.equal(store.get("tasks"),"A tasks");
 assert.throws(()=>change(""),/核实学号/);assert.equal(store.get("grades"),"A grade");assert.equal(store.get("tasks"),"A tasks");
});
test("同一登录重启后保留无学号的历史考级记录，重新认证后不混用",async()=>{
 const store=new Map(),window=new EventTarget();let date="2025-06";
 window.GDUTSchedule={openAcademic:(kind,requestId)=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:true,text:JSON.stringify({cols:["考级课程","考试时间","总成绩"],rows:[["英语四级",date,"506"]]})}})))};
 const ctx={mergeAcademicRows,state:{dataEpoch:1},window,setTimeout,clearTimeout,localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 const create=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync",ctx);
 const a=create();a.reset(true);await a.sync("cet");date="2026-06";
 const b=create();await b.sync("cet");assert.equal(b.cached("cet").rows.length,2);
 b.reset(true);await b.sync("cet");assert.equal(b.cached("cet").rows.length,1);
});

test("cancel or failed semester backup preserves custom classes",async()=>{
 const c=fixture(); c.state.customCourseRules=[{name:"自习"}];
 c.requestConfirmation=async()=>false;
 await c.consumeApiPayload([courses,[],1]);
 assert.equal(c.state.semester,"202601");
 c.requestConfirmation=async()=>true;
 c.appActions.beforeSemesterChange=async()=>{throw Error("backup")};
 await assert.rejects(c.consumeApiPayload([courses,[],1]),/backup/);
 assert.equal(c.state.customCourseRules.length,1);
 c.appActions.beforeSemesterChange=async()=>{};
 await c.consumeApiPayload([courses,[],1]);
 assert.equal(c.state.customCourseRules.length,0);
});

test("compact reminders open only an unambiguous current occurrence",()=>{
 const course={dateKey:"2027-03-01",name:"通信",teacher:"张",room:"A",startPeriod:3,week:1};
 const ctx={window:{},state:{courses:[course]},document:{querySelector:()=>null},render(){},setView(){},showCourseDialog(c){ctx.opened=c},toast(){ctx.stale=true}};
 vm.runInNewContext(section("function compactFocusPayload","function flushFocusSchedule")+section("window.onCourseTarget = raw", "\n};")+"\n};",ctx);
 const [single,multi]=JSON.parse(ctx.compactFocusPayload([[course],[course,course]].map(courses=>({kind:"course",courses,dateKey:course.dateKey}))));
 assert.equal(multi.courseTarget.group,true);
 assert.equal(single.courses,undefined);
 const t=single.courseTarget;
 const raw=JSON.stringify([single.dateKey,t.startPeriod,t.name,t.room,t.teacher]);
 ctx.window.onCourseTarget(raw);
 assert.equal(ctx.opened,course);
 ctx.appActions={};ctx.elements={timetableGrid:{querySelector:()=>null}};ctx.state.partnerMode="compare";ctx.state.weekendMode="hide";ctx.state.currentWeekCourses=ctx.state.courses;ctx.toast=msg=>{ctx.stale=true;ctx.msg=msg};ctx.state.courses.push({...course,name:"信号"});ctx.window.onCourseTarget(JSON.stringify([course.dateKey,3,"","","",true]));assert.match(ctx.msg,/2 门课/);assert.equal(ctx.state.partnerMode,"compare");assert.equal(ctx.state.weekendMode,"hide");
 ctx.state.partnerMode="ta";ctx.render=()=>{ctx.drawn=ctx.state.partnerMode};
 ctx.window.onCourseTarget(JSON.stringify([course.dateKey,3,"","","",true]));
 assert.equal(ctx.drawn,"compare");assert.equal(ctx.state.partnerMode,"ta");
 ctx.appActions.leaveNotificationFocus();assert.equal(ctx.drawn,"ta");
 ctx.stale=false;ctx.opened=null;course.room="B";ctx.window.onCourseTarget(raw);
 assert.ok(ctx.stale);assert.equal(ctx.opened,null);
});

test("跨学期写入失败保留原课表、考试、自定义课和好友",async()=>{
 const c=fixture();
 c.state.customCourseRules=[{name:"自习"}];
 c.state.expandedExamIds.add("旧考试");
 c.archiveSchedule=()=>["history","archived"];
 c.commitStorageBatch=writes=>{assert.equal(writes.length,3);throw Error("quota")};
 await assert.rejects(c.consumeApiPayload([courses,[],1]),/quota/);
 assert.equal(c.state.semester,"202601");
 assert.equal(c.state.schoolCourses[0].name,"旧课");
 assert.equal(c.state.officialExams[0],"旧考试");
 assert.ok(c.state.expandedExamIds.has("旧考试"));
 assert.equal(c.state.customCourseRules[0].name,"自习");
 assert.equal(c.state.partnerMode,"compare");
});

test("登录缺少学号时按请求匹配身份，不将未核实数据写入缓存",async()=>{
 const bus=new EventTarget(),calls=[],state={dataEpoch:7},id="a".repeat(43)+"=";
 bus.GDUTSchedule={openAcademic(kind,requestId){
   calls.push(kind);
   for(const key of ["unrelated",requestId]){
     const owner=key!==requestId?"b".repeat(43)+"=":kind==="cet"?id:"";
     bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId:key,success:true,text:JSON.stringify({owner})}}));
   }
 }};
 const resolve=vm.runInNewContext(section("async function resolveLoginOwner","async function login()")+"\nresolveLoginOwner",{state,window:bus,setTimeout,clearTimeout});
 assert.equal(await resolve("verified",7),"verified");
 assert.equal(await resolve("",6),"");
 assert.equal(await resolve("",7),id);
 assert.deepEqual(calls,["plan","cet"]);
});

test("恢复未提交或写入失败都不淘汰原有七份备份",async()=>{
 const original=Array.from({length:7},(_,i)=>({id:String(i)}));
 const ctx={state:{dataEpoch:1},copyScope:()=>"A",copySerial:0,localDateKey:()=>"today",
   buildCurrentBackupJson:()=>'{"data":{}}',parseLocalCopy:()=>{},toast:()=>{}};
 let entries=original;
 ctx.editCopies=async(_,change,limit=7)=>{entries=change(entries).slice(0,limit)};
 const restore=vm.runInNewContext(section("let restoringCopy=false","function applyRestoredBackup")+"\nrestoreWithCopy",ctx);
 for(const apply of [()=>false,()=>{throw Error("quota")}]){
   ctx.applyRestoredBackup=apply;
   await restore({data:{}});
   assert.deepEqual(Array.from(entries,e=>e.id),original.map(e=>e.id));
 }
 ctx.applyRestoredBackup=p=>{p.onCommitted();return true};
 assert.equal(await restore({data:{}}),true);
 assert.equal(entries.length,7);
 assert.equal(entries[0].reason,"恢复前");
 assert.equal(entries[6].id,"5");
});

test("检查更新：仅允许有效新版本线路，点选优先于自动推荐，下载期间锁定",()=>{
  const list={classList:{toggle(){}},addEventListener(_,fn){this.click=fn}};
  const messages=[];
  const ctx={elements:{appUpdateProbeList:list},escapeHtml,toast:m=>messages.push(m)};
  vm.runInNewContext(section("const APP_UPDATE_CHANNELS =", "function renderAppUpdateDialogState")+
    section("function buildOrderedUpdateDownloadUrls", "function startAppUpdateDownload")+
    section('elements.appUpdateProbeList?.addEventListener("click"', "if (!window.GDUTSchedule?.checkAppUpdate)")+
    "globalThis.state=appUpdateState; resetAppUpdateProbes();",ctx);
  const state=ctx.state;
  const routes={github:"https://github.com/a",ghfast:"https://ghfast.top/a",ghproxy:"https://gh-proxy.com/a"};
  state.latest={ok:true,hasUpdate:true,latestVersionCode:58,downloadRoutes:routes,recommendedDownloadChannel:"ghfast"};
  for(const p of Object.values(state.probes))Object.assign(p,{state:"ok",versionCode:p.channelId==="ghproxy"?57:58});
  function click(id){
    ctx.renderAppUpdateProbes();
    const classes=list.innerHTML.split('data-update-channel="'+id+'"')[0].split('class="').pop().split('"')[0];
    list.click({target:{closest:()=>({dataset:{updateChannel:id},classList:{contains:c=>classes.includes(c)}})}});
  }
  click("jsdelivr");assert.match(messages.pop(),/仅查询/);
  click("ghproxy");assert.equal(state.selectedDownloadChannel,"");
  click("github");assert.equal(ctx.buildOrderedUpdateDownloadUrls(state.latest)[0],routes.github);
  state.downloading=true;click("ghfast");assert.equal(state.selectedDownloadChannel,"github");
  state.downloading=false;state.latest.hasUpdate=false;click("ghfast");assert.match(messages.pop(),/暂无新版本/);
});

test("新版公告切换分类不关闭，重新打开回到新增功能，已读后不再自动弹出",()=>{
  const buttons=[0,1,2].map(()=>({
    addEventListener(_,fn){this.click=fn},setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}
  }));
  const lists=[{},{},{}],content={querySelectorAll:()=>lists},bell={};
  const sheet={querySelector:()=>content,querySelectorAll:()=>buttons,addEventListener(_,fn){this.click=fn}};
  let seen=false,opens=0,closes=0;
  const ctx={document:{body:{append(){}},getElementById:id=>id==="news-bell"?bell:sheet,querySelector:()=>null},
    window:{GDUTSchedule:{shouldShowReleaseNotes:()=>!seen,markReleaseNotesSeen:()=>{seen=true}},setTimeout:fn=>fn()},
    MutationObserver:class{observe(){} disconnect(){}},openDialog:()=>opens++,closeDialog:()=>closes++};
  vm.runInNewContext(section("function initReleaseNotes()", "initMinePhase1Features();"),ctx);
  ctx.initReleaseNotes();
  assert.equal(opens,1);
  for(const i of [1,2,0,2]){
    content.scrollTop=100;
    buttons[i].click();
    sheet.click({target:{closest:sel=>sel==="button"}});
    assert.deepEqual(lists.map(x=>x.hidden),lists.map((_,j)=>i!==j));
    assert.equal(content.scrollTop,0);
    assert.equal(closes,0);
  }
  sheet.click({target:{closest:sel=>sel.includes("#read-news")}});
  assert.equal(closes,1);
  ctx.initReleaseNotes();
  assert.equal(opens,1);
  bell.onclick();
  assert.equal(opens,2);
  assert.equal(lists[0].hidden,false);
});
