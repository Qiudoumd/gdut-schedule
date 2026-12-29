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
    scheduleLegacyRecovery:()=>{},loadPartnerScheduleFromStorage:()=>null,consumeExamText:text=>{ state.officialExams=[text]; },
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
  assert.match(section("function beginLoginSync", "function openSyncUpdateDialog"),/academicSync\.importAll\(false,core\)/);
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
  const document={body:{append:m=>modal=m},createElement:node,querySelector:s=>s==="#grade-menu"?{append:c=>card=c}:s.startsWith(".dialog-backdrop")?null:label};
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
  ctx.state.grades=[{course:"数学",credit:4,score:"88",termCode:"202602"}];
  appActions.refreshAcademicResults("plan");
  assert.match(modal.firstChild.innerHTML,/已修 · 1 门/);
  appActions.resetAcademicDialog();
  const messages=[];
  let changed,blocked=true,disconnected=false;
  ctx.toast=m=>messages.push(m);
  ctx.MutationObserver=class {
    constructor(fn){changed=fn}
    observe(){}
    disconnect(){disconnected=true}
  };
  document.querySelectorAll=()=>[];
  document.querySelector=()=>blocked?{}:null;
  assert.equal(click("cet"),"");
  assert.deepEqual(messages,[]);
  const once=resume;once();assert.equal(resume,once);
  blocked=false;changed([{target:{matches:()=>true}}]);
  assert.match(modal.firstChild.innerHTML,/551/);
  assert.equal(disconnected,true);
  appActions.resetAcademicDialog();
  blocked=true;click("plan");appActions.cancelAcademicWait();
  blocked=false;changed([{target:{matches:()=>true}}]);assert.equal(modal.firstChild.innerHTML,"");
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

test("培养方案并发同步合并，切换账户和静默失败不会污染学分",async()=>{
 const requests=[],state={dataEpoch:1},saved=[];
 const ctx={state,elements:{gradeAuditSyncBtn:{}},appActions:{},localStorage:{removeItem(){}},CREDIT_AUDIT_STORAGE_KEY:"audit",
   safeStorageSet:(k,v)=>saved.push(v),parseCreditAuditResponse:JSON.parse,
   requestCreditAuditViaBridge:()=>new Promise(resolve=>requests.push(resolve))};
 const api=vm.runInNewContext(section("let auditRun=0;","function initPhase4Features()")+"\n({syncCreditAudit,resetCreditAudit})",ctx);
 const sync=()=>api.syncCreditAudit({silent:true});
 const a=sync(),b=sync();
 assert.equal(a,b);assert.equal(requests.length,1);
 requests[0]('{"totalReq":150}');await Promise.all([a,b]);
 assert.equal(state.creditAudit.totalReq,150);
 const failed=sync();requests[1]("login");await failed;
 assert.equal(state.creditAudit.totalReq,150);
 const old=sync();api.resetCreditAudit();requests[2]('{"totalReq":163}');await old;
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

test("3.1.2 单页六项修复，重新打开回到顶部，已读后不再自动弹出",()=>{
  const html=readFileSync(new URL("../app/index.html",import.meta.url),"utf8");
  const dialog=html.slice(html.indexOf('id="release-sheet"'),html.indexOf('id="read-news"'));
  assert.equal(dialog.match(/class="n-item"/g).length,6);
  assert.doesNotMatch(dialog,/n-switch|新增功能/);
  assert.match(dialog,/本次修复/);
  const content={},bell={};
  const sheet={querySelector:()=>content,addEventListener(_,fn){this.click=fn}};
  let seen=false,opens=0,closes=0;
  const ctx={document:{body:{append(){}},getElementById:id=>id==="news-bell"?bell:sheet,querySelector:()=>null},
    window:{GDUTSchedule:{shouldShowReleaseNotes:()=>!seen,markReleaseNotesSeen:()=>{seen=true}},setTimeout:fn=>fn()},
    MutationObserver:class{observe(){} disconnect(){}},openDialog:()=>opens++,closeDialog:()=>closes++};
  vm.runInNewContext(section("function initReleaseNotes()", "initMinePhase1Features();"),ctx);
  ctx.initReleaseNotes();
  assert.equal(opens,1);
  content.scrollTop=100;
  sheet.click({target:{closest:sel=>sel.includes("#read-news")}});
  assert.equal(closes,1);
  ctx.initReleaseNotes();
  assert.equal(opens,1);
  bell.onclick();
  assert.equal(opens,2);
  assert.equal(content.scrollTop,0);
});
test("检查更新仅为 3.1.2 显示三条修复，其他版本沿用远端说明",()=>{
 const summary=vm.runInNewContext(section("function appUpdateSummary","function renderAppUpdateDialogState")+"\nappUpdateSummary");
 const notes=summary({latestVersionName:"3.1.2",notes:["旧说明"]});
 assert.equal(notes.length,3);
 for(const text of ["好友课表","考试安排","四六级","课程成绩","学分","修读状态"])assert.ok(notes.join("").includes(text));
 assert.equal(summary({latestVersionName:"3.1.3",notes:["新说明"]})[0],"新说明");
});

import {normalizeExams,normalizeCustomExams} from "../app/src/exams.js";
function upgradeFixture(){
 const key="gdut-school-cache-v1-unverified", ownerKey="gdut-school-owner-v1";
 const friend={semester:"202601",courses:[{name:"数学"}],exams:[{course:"英语"}]};
 const exams={officialExams:[{course:"物理",date:"2026-12-30"}],customExams:[{course:"自定义",date:"2026-12-31"}]};
 const archive={friend:JSON.stringify(friend),exams:JSON.stringify(exams),courses:JSON.stringify({semester:"202601"}),grades:"keep"};
 const store=new Map([[key,JSON.stringify(archive)],[ownerKey,"A"]]);
 const noop=()=>{},state={dataEpoch:1,semester:"202601",officialExams:[],customExams:[]};
 const ctx={state,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  GRADE_STORAGE_KEY:"grades",PARTNER_STORAGE_KEY:"friend",EXAM_STORAGE_KEY:"exams",STORAGE_KEY:"courses",EXAM_STORAGE_VERSION:2,PARTNER_COLORS:["rose"],
  normalizeExams,normalizeCustomExams,requestConfirmation:async()=>true,formatSemesterHeading:String,loadExamState:noop,
  applyPartnerColorTheme:noop,syncFocusSchedule:noop,render:noop,renderExams:noop,toast:noop};
 const restore=vm.runInNewContext(section("function commitStorageBatch","function applyRestoredBackup")+
  section("function persistedExamState","function saveExamState")+
  section("function loadPartnerScheduleFromStorage","function applyPartnerColorTheme")+
  section("const profileKey=","let recoveryTimer")+"\nrestoreLegacySchedules",ctx);
 return {store,key,state,ctx,restore,ownerKey};
}
test("3.1.1 隔离区恢复好友课表、好友考试和本人考试，保留其他归档且不重复恢复",async()=>{
 const {store,key,state,restore}=upgradeFixture();await restore();
 assert.equal(state.partnerMode,"compare");assert.equal(state.partnerSchedule.courses[0].name,"数学");
 assert.equal(state.partnerSchedule.exams[0].course,"英语");
 const e=JSON.parse(store.get("exams"));assert.equal(e.officialExams[0].course,"物理");assert.equal(e.customExams[0].course,"自定义");
 assert.equal(JSON.parse(store.get(key)).grades,"keep");
 store.delete("friend");await restore();assert.equal(store.has("friend"),false);
});
test("取消、跨学期、确认时换号均不导入，确认后也不覆盖新好友和最新考试",async()=>{
 for(const mode of ["cancel","term","account","existing"]){
   const {store,key,state,ctx,restore,ownerKey}=upgradeFixture(),before=store.get(key);
   if(mode==="term")state.semester="202602";
   if(mode==="existing"){store.set("friend","new");state.officialExams=[{course:"新考试"}];}
   ctx.requestConfirmation=async()=>{if(mode==="account")store.set(ownerKey,"B");return mode!=="cancel"};
   await restore();
   if(mode==="existing"){
     assert.equal(store.get("friend"),"new");assert.equal(JSON.parse(store.get("exams")).officialExams[0].course,"新考试");
   }else{assert.equal(store.get(key),before);assert.equal(store.has("friend"),false);assert.equal(store.has("exams"),false)}
 }
});
test("首登串行与并行导入：单项超时单独补拉，查询复用重试结果，身份核实表无需重查",async()=>{
 for(const serial of [true,false])for(const seeded of [true,false]){
  const store=new Map(),calls=[],bus=new EventTarget(),plan={owner:"A",cols:["课程名称"],rows:[["数学"]]};
  const ctx={mergeAcademicRows,window:bus,state:{dataEpoch:1},setTimeout:(f,t)=>setTimeout(f,t===30000?20:1),clearTimeout,
   localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
  bus.GDUTSchedule={serialAcademicReads:()=>serial,openAcademic:(kind,requestId)=>{
    calls.push(kind);
    if(kind==="cet"&&calls.filter(k=>k==="cet").length===1)return;
    const data=kind==="plan"?plan:{owner:"A",cols:["考试名称","考试时间","总分"],rows:[["英语四级","2025年6月","498"]]};
    queueMicrotask(()=>bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:true,text:JSON.stringify(data)}})));
  }};
  const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
  api.reset(true,"A",true);api.seed(seeded?{plan}:{});
  const task=api.importAll(),result=await api.query("cet");await task;
  assert.equal(result.value.rows[0][2],"498");assert.equal(api.cached("plan").rows[0][0],"数学");
  assert.equal(calls.filter(k=>k==="plan").length,seeded?0:1);assert.equal(calls.filter(k=>k==="cet").length,2);
 }
});

test("旧学期好友不阻塞恢复，更名、删除只影响当前学期",async()=>{
 const {state,store,ctx,restore}=upgradeFixture();
 const last={semester:"202502",label:"旧",courses:[{name:"旧课"}]};
 store.set("friend",JSON.stringify(last));
 await restore();
 assert.equal(state.partnerSchedule.courses[0].name,"数学");
 ctx.saveCurrentPartner({...state.partnerSchedule,label:"新"});
 assert.equal(ctx.loadPartnerScheduleFromStorage().label,"新");
 ctx.saveCurrentPartner(null);
 assert.equal(ctx.loadPartnerScheduleFromStorage(),null);
 state.semester="202502";
 assert.equal(ctx.loadPartnerScheduleFromStorage().label,"旧");
});

test("部分恢复逐项补齐两类考试，冲突保留新安排，旧冲突记录留档",async()=>{
 const {state,store,key,restore}=upgradeFixture();
 const archive=JSON.parse(store.get(key)),e=JSON.parse(archive.exams);
 e.officialExams.push({id:"A",course:"已有",date:"2026-12-30",location:"旧地点"});
 archive.exams=JSON.stringify(e);store.set(key,JSON.stringify(archive));
 state.officialExams=[{id:"A",course:"已有",date:"2026-12-30",location:"新地点"}];
 state.customExams=[{id:"B",course:"个人",date:"2026-12-29"}];
 await restore();
 const saved=JSON.parse(store.get("exams"));
 assert.equal(saved.officialExams.length,2);assert.equal(saved.customExams.length,2);
 assert.equal(saved.officialExams[0].location,"新地点");
 assert.equal(JSON.parse(JSON.parse(store.get(key)).exams).officialExams[0].location,"旧地点");
});

test("多账号只确认未归属旧档，不读取其他账号档案，不允许二次认领",async()=>{
 const {ctx,store,key,restore,ownerKey}=upgradeFixture();
 const other="gdut-school-cache-v1-B";
 ctx.localStorage[other]="other";store.set(other,"unchanged");
 let asks=0;ctx.requestConfirmation=async()=>{asks++;return true};
 await restore();assert.equal(asks,1);assert.equal(store.get(other),"unchanged");
 const archive=JSON.parse(store.get(key));assert.equal(archive.claimedBy,"A");
 archive.friend=store.get("friend");store.set(key,JSON.stringify(archive));store.delete("friend");
 store.set(ownerKey,"B");await restore();assert.equal(asks,1);assert.equal(store.has("friend"),false);
});

test("好友恢复确认期间写入其他学期、写入失败均不破坏归档",async()=>{
 for(const race of [true,false]){
  const {ctx,store,key,restore}=upgradeFixture(),before=store.get(key);
  if(race)ctx.requestConfirmation=async()=>{store.set("friend","new");return true};
  else ctx.localStorage.setItem=(k,v)=>{if(k==="exams")throw Error("full");store.set(k,v)};
  if(race)await restore();else await assert.rejects(restore);
  assert.equal(store.get(key),before);assert.equal(store.get("friend"),race?"new":undefined);
 }
});

test("旧档已有明确账号时拒绝其他账号认领，不展示确认框",async()=>{
 for(const k of ["grades","gdut-academic-v1-cet","gdut-academic-v1-plan"]){
  const {ctx,store,key,restore}=upgradeFixture(),archive=JSON.parse(store.get(key));
  archive[k]=JSON.stringify({owner:"B"});store.set(key,JSON.stringify(archive));
  ctx.requestConfirmation=()=>assert.fail("不应要求认领他人数据");
  await restore();assert.equal(store.has("friend"),false);
 }
});

test("无学期的单好友旧缓存只绑定首次加载的学期",()=>{
 const {ctx,store,state}=upgradeFixture();
 store.set("friend",JSON.stringify({courses:[{name:"旧课程"}]}));
 assert.equal(ctx.loadPartnerScheduleFromStorage().semester,"202601");
 state.semester="202602";assert.equal(ctx.loadPartnerScheduleFromStorage(),null);
 ctx.saveCurrentPartner({exams:[{course:"新学期考试"}]});
 state.semester="202601";assert.equal(ctx.loadPartnerScheduleFromStorage().courses[0].name,"旧课程");
});

test("四六级八位日期、跨字段修正与缺日期学期回退",()=>{
 const prior={owner:"A",cols:["考试名称","考试日期","总分"],rows:[["英语四级","20250615","500"],["英语六级","20241201","450"]]};
 const fresh={owner:"A",cols:["考级课程","考试时间","总成绩","学年学期"],rows:[["英语四级","2025-06","510",""],["英语四级","","520","2026春季"]]};
 const t=mergeAcademicRows("cet",prior,fresh),four=cetHistory(t,4);
 assert.equal(four.entries.length,2);assert.equal(four.latest.score,520);
 assert.equal(four.entries[1].score,510);assert.equal(cetHistory(t,6).best.score,450);
});
test("未通过与过期课表不计在修，下一学期重修可重新在修",()=>{
 const t={cols:["计划类型","培养计划","课程编号","课程名称","学分","修读状态"],rows:[["主修","A","C","课程","3",""]]};
 const course={courseCode:"C",week:8},grade={courseCode:"C",score:"50",termCode:"202601",credit:3};
 const run=(g,termCode,week)=>studyPlans(t,g,[course],{termCode,week})[0];
 assert.equal(run([grade],"202601",6).current,0);
 assert.equal(run([grade],"202602",6).current,3);
 assert.equal(run([],"202601",9).current,0);
 t.rows[0][5]="未通过";assert.equal(run([{...grade,score:"95"}],"202601",7).done,0);
});
test("同名方案按计划编号分开，同一课号的不同学期不吞行也不重复授分",()=>{
 const t={cols:["计划类型","培养计划","课程编号","课程名称","学分","开课学期","计划编号"],rows:[
 ["主修","A","C","课程","3","1","a"],["主修","A","C","课程","3","2","a"],["主修","A","C","课程","3","1","b"]]};
 const plans=studyPlans(t,[{courseCode:"C",credit:3,score:"80"}]);
 assert.equal(plans.length,2);assert.equal(plans[0].total,6);assert.equal(plans[0].done,0);
});

test("四六级一次空响应标记历史，下一次完整结果更正分数，连续确认空才清空",async()=>{
 const store=new Map(),bus=new EventTarget(),ctx={mergeAcademicRows,window:bus,state:{dataEpoch:1},setTimeout,clearTimeout,
 localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 let rows=[["英语四级","20250615","501"]];
 bus.GDUTSchedule={openAcademic:(kind,requestId)=>queueMicrotask(()=>bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:true,text:JSON.stringify({owner:"A",cols:["考试名称","考试时间","总分"],rows,confirmed:true})}})))};
 const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
 await api.sync("cet");rows=[];await api.sync("cet");
 assert.equal(api.cached("cet").emptyPending,true);assert.equal(api.cached("cet").rows.length,1);
 rows=[["英语四级","2025-06","507"]];await api.sync("cet");
 assert.equal(cetHistory(api.cached("cet"),4).best.score,507);
 rows=[];await api.sync("cet");await api.sync("cet");
 assert.equal(api.cached("cet").rows.length,0);
});

test("学习计划先出现表头，轮询等待真实课程后才完成",()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xsjxjhxx!xsjxjhList.action";
 c.document=doc([{jhlxmc:"培养方案",sydx:"信息工程",jxjhdm:"1"}]);
 const frame={remove(){}};
 c.document.createElement=()=>frame;
 read("plan");
 const header={kcmc:"课程名称",kcbh:"课程编号",xf:"学分",xdfsmc:"修读方式"};
 const w=frame.contentWindow={location:{pathname:"/xsjxjhxx!jxjhKc.action"},document:doc([header])};
 assert.equal(read("plan"),undefined);
 assert.equal(c.__gdutRead.index,0);
 w.document=doc([header,{kcmc:"信号",kcbh:"X",xf:"3",xdfsmc:"必修"}]);
 const table=JSON.parse(read("plan"));
 assert.deepEqual(table.rows.map(r=>r[3]),["信号"]);
 assert.equal(studyPlans(table,[{courseCode:"X",credit:3,score:"83"}])[0].done,3);
});
test("旧版只有表头的缓存触发重新导入，混合缓存保留真实课",()=>{
 const key="gdut-academic-v1-plan",store=new Map();
 const ctx={mergeAcademicRows,state:{dataEpoch:1},window:{},setTimeout,clearTimeout,
   localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
 const cols=["课程名称","学分","课程性质"],rows=[["课程 名称","学分","修读方式"]];
 store.set(key,JSON.stringify({cols,rows}));
 assert.equal(api.cached("plan"),null);
 assert.equal(store.has(key),false);
 rows.push(["英语","2","必修"]);
 store.set(key,JSON.stringify({cols,rows}));
 assert.deepEqual(JSON.parse(JSON.stringify(api.cached("plan").rows)),[rows[1]]);
 assert.deepEqual(JSON.parse(store.get(key)).rows,[rows[1]]);
 assert.equal(studyPlans({cols,rows})[0].items.length,1);
});

function planPages(pages,total,engine="jq"){
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xsjxjhxx!xsjxjhList.action";
 c.document=doc([{jhlxmc:"培养方案",sydx:"信息工程",jxjhdm:"1"}]);
 const frame={remove(){}};
 c.document.createElement=()=>frame;
 read("plan");
 const grid={grid:{},p:{lastpage:pages.length,records:total,colModel:[{name:"kcmc"}]}};
 const w=frame.contentWindow={location:{pathname:"/xsjxjhxx!jxjhKc.action"}};
 for(const [i,ids] of pages.entries()){
   const rows=ids.map(kcbh=>({kcbh,kcmc:"课程"+kcbh,xf:3}));
   const d=doc(rows);
   grid.p.page=i+1;
   w.document={...d,querySelectorAll:s=>s==="table"?[engine==="jq"?grid:{}]:d.querySelectorAll(s)};
   w.jQuery=()=>({trigger(){},datagrid:method=>method==="options"?
     {columns:[[{field:"kcmc"}]],pageNumber:i+1,pagination:true,pageSize:2}:{total,rows}});
   w.jQuery.data=()=>true;
   const result=read("plan");
   if(result!==undefined)return result;
 }
}
for(const engine of ["jq","easy"])test(engine+" 课程分页缺行或跨页重复时拒绝确认，完整列表才可写缓存",()=>{
 assert.equal(planPages([["A"],["C"]],3,engine),"incomplete");
 assert.equal(planPages([["A","B"],["B","C"]],4,engine),"incomplete");
 assert.equal(JSON.parse(planPages([["A","B"],["C"]],3,engine)).rows.length,3);
});
const planCols=["计划类型","培养计划","课程编号","课程名称","学分","开课学期"];
const physics=["培养方案","信息工程","A","物理","3","1"];
const physicsGrade={courseCode:"A",course:"物理",score:"80",credit:3,termCode:"202601"};
const physicsPlan=(g,rows=[physics],courses=[])=>studyPlans({cols:planCols,rows},g,courses,{termCode:"202601"})[0];
test("同一课程多建议学期只计一次，保留两个建议学期",()=>{
 const rows=[physics,[...physics.slice(0,4),"3.0","2"]];
 const p=physicsPlan([physicsGrade],rows);
 assert.equal(p.done,3);assert.equal(p.total,3);assert.equal(p.items[0].term,"1、2");
 assert.equal(physicsPlan([],rows,[{courseCode:"A"}]).current,3);
});
test("同号异名或学分冲突不认定为已修",()=>{
 for(const change of [{course:"英语",credit:1},{course:"英语"},{credit:1}])
   assert.equal(physicsPlan([{...physicsGrade,...change}]).done,0);
 assert.equal(physicsPlan([physicsGrade]).done,3);
});
test("本学期失效成绩不能阻止在修，有效未通过仍停止在修",()=>{
 for(const effective of ["0","false","否","1"]){
   const p=physicsPlan([{...physicsGrade,effective,score:"51"}],[physics],[{courseCode:"A"}]);
   assert.equal(p.current,effective==="1"?0:3);
 }
});

test("学习计划缺页失败和未确认的部分结果均保留完整缓存，重启后仍能读取",async()=>{
 const store=new Map(),bus=new EventTarget();
 const ctx={mergeAcademicRows,state:{dataEpoch:1},window:bus,setTimeout,clearTimeout,
   localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 const create=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync",ctx);
 const api=create();
 let id;
 bus.GDUTSchedule={openAcademic:(_,requestId)=>{id=requestId}};
 const send=async(success,confirmed,rows)=>{
   const pending=api.sync("plan");
   bus.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId:id,success,message:"incomplete",
     text:JSON.stringify({cols:planCols,rows,confirmed})}}));
   return pending;
 };
 const rows=[physics,["培养方案","信息工程","B","数学","4","2"]];
 assert.equal((await send(true,true,rows)).value.rows.length,2);
 for(const success of [false,true]){
   assert.equal((await send(success,false,[physics])).value,null);
   assert.equal(api.cached("plan").rows.length,2);
   assert.equal(create().cached("plan").rows.length,2);
 }
});
test("不同培养模块同号不能合并或重复授分",()=>{
 const t={cols:[...planCols,"模块方向"],rows:[[...physics,"方向一"],[...physics,"方向二"]]};
 const [plan]=studyPlans(t,[physicsGrade]);
 assert.equal(plan.items.length,2);assert.equal(plan.done,0);
});

test("四六级声明三条但两页只有两条时保留原三次记录和550最高分",async()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xskjcjxx!kjcjList.action";
 const grid={grid:{},p:{page:1,lastpage:2,records:3,colModel:[{name:"kjkcmc"}]}};
 c.jQuery=()=>({trigger(){}});
 const page=(n,rows)=>{
   grid.p.page=n;
   const d=doc(rows.map(([kssj,zcj])=>({kjkcmc:"英语四级",kssj,zcj})));
   c.document={...d,querySelectorAll:s=>s==="table"?[grid]:d.querySelectorAll(s)};
   return read("cet");
 };
 const rows=[["2025-06","480"],["2025-12","550"],["2026-06","490"]];
 const window=new EventTarget(),store=new Map();
 const ctx={window,mergeAcademicRows,state:{dataEpoch:1},setTimeout,clearTimeout,
   localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k)},safeStorageSet:(k,v)=>store.set(k,v)};
 const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
 let id;
 window.GDUTSchedule={openAcademic:(_,requestId)=>{id=requestId}};
 async function send(text){
   const result=api.sync("cet");
   window.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId:id,success:text!=="incomplete",text,message:"incomplete"}}));
   await result;
 }
 await send(JSON.stringify({owner:"A",cols:["考级课程","考试时间","总成绩"],confirmed:true,rows:rows.map(r=>["英语四级",...r])}));
 assert.equal(page(1,[rows[0]]),undefined);
 const partial=page(2,[rows[2]]);
 await send(partial==="incomplete"?partial:JSON.stringify({...JSON.parse(partial),owner:"A"}));
 assert.equal(api.cached("cet").rows.length,3);
 assert.equal(cetHistory(api.cached("cet"),4).best.score,550);
 assert.equal(partial,"incomplete");
});
test("同学期空考试响应保护原安排，手动确认后才清除官方记录",async()=>{
 const state={dataEpoch:1,semester:"202601",officialExams:["物理"],customExams:["自定义"]};
 let saves=0,asks=0,accept=false;
 const ctx={state,SEMESTER:state.semester,requestExamsViaBridge:async()=>'{"total":0,"rows":[]}',
   requestConfirmation:async()=>{asks++;return accept},parseExamResponse:()=>[],mergeExamLists:(a,b)=>a.concat(b),
   saveExamState:()=>saves++,syncFocusSchedule(){},renderAccount(){},render(){},renderExams(){}};
 vm.runInNewContext(section("function consumeExamText","async function syncExams"),ctx);
 await assert.rejects(ctx.fetchExamsFromWebView(null,true),/保留/);
 assert.equal(asks,0);assert.equal(saves,0);
 await assert.rejects(ctx.fetchExamsFromWebView(null,false),/保留/);
 assert.equal(state.officialExams[0],"物理");assert.equal(saves,0);
 accept=true;await ctx.fetchExamsFromWebView(null,false);
 assert.equal(state.officialExams.length,0);assert.equal(state.exams[0],"自定义");assert.equal(saves,1);
 await ctx.fetchExamsFromWebView(null,true);assert.equal(asks,2);
});

test("四六级空记录可确认，跨页重复拒绝，其他考级参与校验但不展示",()=>{
 function run(pages,total){
   const {context:c,doc,read}=schoolReader();
   c.location.pathname="/xskjcjxx!kjcjList.action";
   const grid={grid:{},p:{lastpage:total?pages.length:0,records:total,_index:{},colModel:[{name:"kjkcmc"}]}};
   c.jQuery=()=>({trigger(){}});
   for(const [i,items] of pages.entries()){
     grid.p.page=i+1;
     const d=doc(items.map(kssj=>({kjkcmc:kssj==="other"?"计算机二级":"英语四级",kssj,zcj:"490"})));
     c.document={...d,body:{innerText:"共 0 条"},querySelectorAll:s=>s==="table"?[grid]:d.querySelectorAll(s)};
     const result=read("cet");if(result!==undefined)return result;
   }
 }
 assert.equal(JSON.parse(run([[]],0)).rows.length,0);
 assert.equal(run([["2025-06","2025-12"],["2025-12","2026-06"]],4),"incomplete");
 assert.equal(JSON.parse(run([["other","2025-12"],["2026-06"]],3)).rows.length,2);
});
test("考试空列表确认期间切换账号，不写入新账号",async()=>{
 const state={dataEpoch:1,semester:"202601",officialExams:["旧账号"]};
 const ctx={state,SEMESTER:state.semester,requestExamsViaBridge:async()=>'{"total":0,"rows":[]}',
   requestConfirmation:async()=>{state.dataEpoch++;state.officialExams=["新账号"];return true},
   parseExamResponse:()=>[],consumeExamText:()=>assert.fail("不应覆盖")};
 vm.runInNewContext(section("async function fetchExamsFromWebView","async function syncExams"),ctx);
 await ctx.fetchExamsFromWebView();
 assert.deepEqual(state.officialExams,["新账号"]);
});

test("学校限制页不继续读表，404和禁止访问不触发自动重试",async()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xsjxjhxx!xsjxjhList.action";c.document=doc([]);
 c.document.body.innerText="因您多次访问不存在页面，现禁止访问系统5分钟 直到：2026-12-29 20:45:49";
 assert.match(read("plan"),/^paused:.*20:45:49/);
 assert.equal(c.__gdutRead,undefined);
 const window=new EventTarget(),calls=[];
 const ctx={window,mergeAcademicRows,state:{dataEpoch:1},setTimeout,clearTimeout,
 localStorage:{getItem:()=>null,removeItem(){}},safeStorageSet(){}};
 window.GDUTSchedule={openAcademic:(kind,requestId)=>{
   calls.push(kind);
   queueMicrotask(()=>window.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:false,message:kind==="cet"?"教务页面不可用（HTTP 404）":"教务访问暂受限"}})));
 }};
 const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+"\ncreateAcademicSync()",ctx);
 await api.importAll();
 assert.deepEqual(calls,["cet","plan"]);
});

test("单次登录分阶段完成全部同步，访问限制或换号后不再发出后续请求",async()=>{
 for(const mode of ["normal","pause","switch","retry","local404"]){
   let ready,blocked=false;
   const calls=[],window=new EventTarget(),state={semester:"202601",dataEpoch:1,officialExams:[]};
   const ctx={state,window,SEMESTER:state.semester,mergeAcademicRows,queueMicrotask,clearTimeout,
     setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms),
     localStorage:{getItem:()=>null,removeItem(){}},safeStorageSet(){},appActions:{},
     fetchFromWebView:()=>{calls.push("schedule");return new Promise(r=>ready=r)},
     requestExamsViaBridge:async()=>{calls.push("exams");return "ok"},
     consumeExamText:()=>{},fetchGradesFromWebView:async()=>{calls.push("grades")},
     syncCreditAudit:async()=>calls.push("audit"),renderGrades(){},renderExams(){},loadExamState(){},examDiffKey(){}};
   window.GDUTSchedule={schoolSyncWarning:()=>blocked?"教务访问暂受限":null,openAcademic:(kind,requestId)=>{
     calls.push(kind);
     const fail=mode==="local404"&&kind==="plan"||mode==="retry"&&kind==="plan"&&calls.filter(k=>k==="plan").length===1;
     const table=kind==="plan"?{cols:["课程名称"],rows:[["数学"]]}:{cols:["考级课程","考试时间","总成绩"],rows:[["英语四级","2026-06","520"]]};
     queueMicrotask(()=>window.dispatchEvent(new CustomEvent("gdut-academic",{detail:{requestId,success:!fail,message:mode==="local404"?"HTTP 404":"网络超时",text:JSON.stringify(table)}})));
   }};
   const api=vm.runInNewContext(section("function createAcademicSync()", "const academicSync = createAcademicSync();")+
     "const academicSync=createAcademicSync();"+
     section("async function fetchExamsFromWebView","function requestGradesViaBridge")+
     section("let pendingGradeSync;","async function fetchFromWebView")+
     section("function beginLoginSync","async function login()")+"\n({beginLoginSync,academicSync,syncGrades})",ctx);
   const job=api.beginLoginSync(1),tap=api.academicSync.query("plan");
   assert.equal(api.syncGrades(),job.gradePromise);
   assert.deepEqual(calls,["schedule"]);
   if(mode==="pause")blocked=true;
   if(mode==="switch")state.dataEpoch++;
   ready();const failures=await job.done;
   if(mode==="local404"){
     assert.deepEqual([...failures],["学习计划"]);
     assert.equal(calls.filter(k=>k==="plan").length,1);
     continue;
   }
   if(mode==="retry")assert.equal(failures.length,0);
   if(mode==="pause"||mode==="switch"){
     assert.deepEqual(calls,["schedule"]);assert.ok(!(await tap)?.value);
   }else{
     assert.deepEqual(calls.slice(0,3),["schedule","exams","grades"]);
     assert.equal((await tap).value.rows[0][0],"数学");
     assert.equal(api.academicSync.cached("cet").rows[0][2],"520");
     assert.equal(calls.filter(k=>k==="audit").length,1);
     assert.equal(calls.length,mode==="normal"?6:7);
   }
 }
});
test("教务内置页正文及 iframe 返回不存在页面时立即停止读取",()=>{
 for(const msg of ["404 Not Found","您访问的页面不存在"]){
   const {context:c,doc,read}=schoolReader();
   c.location.pathname="/xsjxjhxx!xsjxjhList.action";
   c.document=doc([]);c.document.body.innerText=msg;
   assert.equal(read("plan"),"missingPage");
   c.document=doc([{jhlxmc:"培养方案",jxjhdm:"a"}]);
   const frame={remove(){}};
   c.document.createElement=()=>frame;
   read("plan");
   const d=doc([]);d.body.innerText=msg;
   frame.contentWindow={location:{pathname:"/xsjxjhxx!jxjhKc.action"},document:d};
   assert.equal(read("plan"),"missingPage");
 }
});

test("隐藏教务表格返回HTTP 200错误正文，空白页面也能停止查询",()=>{
 const {context:c,doc,read}=schoolReader();
 c.location.pathname="/xskjcjxx!kjcjList.action";
 let handler;
 c.document=doc([]);c.document.defaultView=c;
 c.jQuery=()=>({on:(name,fn)=>handler=fn});c.jQuery.fn={on:true};
 assert.equal(read("cet"),undefined);
 handler(null,{status:200,responseText:'{"code":404}'});
 assert.equal(read("cet"),undefined);
 handler(null,{status:200,responseText:"<html><body>404 Not Found</body></html>"});
 assert.equal(read("cet"),"missingPage");
});

test("已结课未出分不列为待修，同次考试缓存保留已修，撤销后不计",()=>{
 const table={cols:["计划类型","培养计划","课程编号","课程名称","学分"],rows:[["主修","A","C","课程","3"]]};
 const run=(grades,week)=>studyPlans(table,grades,[{courseCode:"C",week:8}],{termCode:"202601",week})[0];
 const cached={courseCode:"C",scoreCode:"123",termCode:"202601",score:"80",credit:3,gradeStatus:"cached",scoreFromCache:true,matchedCachedScore:true};
 assert.equal(run([{...cached,matchedCachedScore:false}],12).done,0);
 assert.equal(run([],12).items[0].state,5);
 for(const w of [5,12])assert.equal(run([cached],w).done,3);
 assert.equal(run([{...cached,effective:"0"}],12).done,0);
});
