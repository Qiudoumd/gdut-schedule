import test from "node:test";
import assert from "node:assert/strict";
import {parseGradeResponse, reconcileGrades, normalizeGrades, calculateWeightedGpa,
  isPassedCreditGrade} from "../app/src/grades.js";

const base = {cjdm:123,xnxqdm:"202601",kcbh:"A",kcmc:"测量（实验）",xf:2};
const sync = (rows,detailRows=[],flags={},old=[]) =>
  reconcileGrades(parseGradeResponse(JSON.stringify({rows,detailRows,...flags})),old);
const old = sync([{...base,zcj:85,cjjd:3.5}], [{...base,cj1:0,bl1:"20％"}]);

test("补全总分，保留官方零分和分项零分",()=>{
  const detail={...base,cjdm:"123",zcj:83};
  assert.equal(sync([{...base,cjjd:"0"}],[detail])[0].score,"83");
  const [zero]=sync([{...base,zcj:0,cjjd:0}],[detail],{},old);
  assert.equal(zero.gpa,0);
  assert.equal(zero.score,"0");
  assert.equal(old[0].splits[0].score,"0");
  assert.equal(old[0].splits[0].ratio,20);
});

test("单接口失效、空响应、历史明细和缓存重载",()=>{
  const [cached]=sync([base],[],{detailsAvailable:false},old);
  assert.equal(cached.score,"85");
  assert.equal(normalizeGrades([cached])[0].gradeStatus,"cached");
  assert.equal(cached.splits.length,1);
  assert.equal(sync([],[{...base,zcj:85}],{mainComplete:false},old)[0].gpaEstimated,false);
  assert.throws(()=>sync([],[],{},old));
  assert.equal(sync([{...base,zcj:88}],[],{},old)[0].splits.length,0);
});

test("评教限制、撤销和未公布不复用旧分数",()=>{
  for (const [zcj,status] of [["未评教","evaluation"],["待公布","pending"],["作废","revoked"]]) {
    const [g]=sync([{...base,zcj}],[{...base,zcj:90,cj1:90,bl1:100}],{detailsAvailable:false},old);
    assert.equal(g.gradeStatus,status);
    assert.equal(isPassedCreditGrade(g),false);
  }
});

test("匹配规范化括号，拒绝歧义补考和同名异号课程",()=>{
  const d={...base,cjdm:null,kcmc:"测量 (实验)",zcj:80};
  assert.equal(sync([base],[d])[0].score,"80");
  const attempts=sync([base,{...base,cjdm:124,ksxzmc:"补考"}],[d]);
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(g=>!g.score));
  const other=sync([base],[{...d,kcbh:"B"}]);
  assert.equal(other.length,2);
  assert.equal(other[0].score,"");
});

test("缺分、低于及格线和失效记录不获得学分",()=>{
  for(const row of [{},{zcj:59},{zcj:"缺考"},{zcj:90,isactive:0}])
    assert.equal(isPassedCreditGrade(sync([{...base,...row}])[0]),false);
  assert.equal(calculateWeightedGpa(sync([{...base,zcj:0,cjjd:0}])).gpa,0);
});

test("同步返回空字段不清除已有有效分数，冲突明细不覆盖新总分",()=>{
  assert.equal(sync([base],[],{},old)[0].score,"85");
  const [changed]=sync([{...base,zcj:90}],[{...base,zcj:85,cj1:99}],{},old);
  assert.equal(changed.score,"90");
  assert.equal(changed.splits.length,0);
  assert.throws(()=>sync([null]));
});

test("辅修缓存不会因查卷缺少培养计划字段变成主修",()=>{
  const prior=sync([{...base,jhlxdm:"02",zcj:80,cjjd:3}]);
  const [current]=sync([],[{...base,zcj:80}],{mainComplete:false},prior);
  assert.equal(current.programTrack,"minor");
  assert.equal(current.gpa,3);
});

test("主接口分页不全保留未返回记录，完整同步允许学校移除记录",()=>{
  const updated={...base,kcbh:"B",cjdm:222,kcmc:"新课程",zcj:90};
  assert.equal(sync([updated],[],{mainComplete:false},old).length,2);
  assert.equal(sync([updated],[],{},old).length,1);
});

test("失效记录不能因主接口失败而恢复绩点，含再次加载缓存",()=>{
 const prior=sync([{...base,zcj:80,cjjd:3,isactive:0}]);
 const rows=sync([],[{...base,zcj:80}],{mainComplete:false},prior);
 for(const grades of [rows,normalizeGrades(rows)]){
   assert.equal(calculateWeightedGpa(grades).includedCount,0);
   assert.equal(isPassedCreditGrade(grades[0]),false);
 }
});
test("两个来源编号不同的同一成绩只加权一次，重修与官方绩点分开处理",()=>{
 const main={...base,zcj:80,cjjd:3};
 const grades=sync([main],[{...main,cjdm:"other",cj1:70}]);
 assert.equal(grades.length,1);
 assert.equal(calculateWeightedGpa(grades).credits,2);
 const retake={...base,ksxzmc:"重修",zcj:88};
 assert.equal(sync([],[retake])[0].gpa,1);
 assert.equal(sync([{...retake,cjjd:2.5}])[0].gpa,2.5);
});
test("历史总分和分项推算均不计入正式统计",()=>{
 for(const rows of [sync([base],[],{},old),sync([{...base,cj1:85,bl1:100}])]){
   assert.equal(calculateWeightedGpa(rows).includedCount,0);
   assert.equal(isPassedCreditGrade(rows[0]),false);
 }
});

const main={kcmc:"X",kcbh:"C",cjdm:"A",xnxqdm:"202601",xf:3,ksxzmc:"正常考试",zcj:""};
const detail={...main,zcj:83,cj1:92,bl1:40};
const readPair=(m,d)=>parseGradeResponse(JSON.stringify({rows:[m],detailRows:d?[d]:[]}));
for(const [label,change] of [["同号",{}],["编号变化",{cjdm:"B"}],["考试性质别名",{ksxzmc:"正常"}]]){
 test(label+"：空总分由唯一查卷记录补全",()=>{
   const list=sync([main],[{...detail,...change}]);
   assert.equal(list.length,1);assert.equal(list[0].score,"83");
   assert.equal(list[0].splits.length,1);assert.equal(calculateWeightedGpa(list).credits,3);
 });
}
test("主表有总分，查卷仅有分项仍能合并",()=>{
 const [g]=sync([{...main,zcj:83,cjjd:3.3}],[{...detail,zcj:""}]);
 assert.equal(g.score,"83");assert.equal(g.splits[0].score,"92");
});
test("两份总成绩冲突只保留主表，标记冲突且不套用历史分项",()=>{
 const m={...main,zcj:80,cjjd:3},prior=sync([m],[{...detail,zcj:80}]);
 const [g]=sync([m],[detail],{},prior);
 assert.equal(g.score,"80");assert.equal(g.splits.length,0);assert.equal(g.gradeIssue,"score-conflict");
});
test("查卷空列表不视为完整，两边确实无记录允许为空",()=>{
 assert.equal(readPair(main,null).detailsAvailable,false);
 assert.equal(parseGradeResponse('{"rows":[],"detailRows":[]}').detailsAvailable,true);
});
for(const [label,change] of [["重修与正考",{ksxzmc:"重修"}],["同号异名",{kcmc:"Y"}]]){
 test(label+"：不拼接分数且标明冲突",()=>{
  const [g]=sync([main],[{...detail,...change}]);
  assert.equal(g.score,"");assert.equal(g.splits.length,0);assert.equal(g.gradeIssue,"identity-conflict");
 });
}
test("部分同步编号变更不追加同一次考试缓存",()=>{
 const prior=sync([main],[detail]);
 const list=sync([{...main,cjdm:"B",zcj:83,cjjd:3.3}],[],{mainComplete:false},prior);
 assert.equal(list.length,1);
});
test("超界总成绩、绩点和分项不参与统计",()=>{
 for(const values of [{zcj:110,cjjd:6},{zcj:-1,cjjd:1},{zcj:80,cjjd:6}]){
   const list=sync([{...main,...values}]);
   assert.equal(calculateWeightedGpa(list).includedCount,0);
   assert.equal(list[0].gradeIssue,"invalid");
 }
 const [g]=sync([main],[{...detail,cj1:111,bl1:140}]);
 assert.equal(g.splits.length,0);assert.equal(g.score,"83");
});
test("待审核、撤销、失效明细不计入正式绩点与学分",()=>{
 for(const cjbzmc of ["待审核","已撤销","作废"]){
  const list=sync([{...main,zcj:88,cjjd:3.8,cjbzmc}]);
  assert.equal(calculateWeightedGpa(list).includedCount,0);assert.equal(isPassedCreditGrade(list[0]),false);
 }
 assert.equal(sync([main],[{...detail,isactive:0}])[0].score,"");
});

test("同号课程冲突时不恢复缓存总成绩",()=>{
 const [g]=sync([main],[{...detail,kcmc:"Y"}],{},sync([main],[detail]));
 assert.equal(g.score,"");assert.equal(g.splits.length,0);
});
test("异常比例不能参与估算，重新加载仍保留异常标记",()=>{
 for(const bl1 of [-5,101,60]){
   const [g]=sync([main],[{...detail,zcj:"",bl1,cj4:90,bl4:60}]);
   assert.equal(g.gradeIssue,"invalid");assert.equal(g.score,"");
   assert.equal(normalizeGrades([g])[0].gradeIssue,"invalid");
 }
});

test("部分同步时换号且缺分，只恢复唯一同次考试的80分，恢复后不重复计入",()=>{
 const old=sync([{...main,zcj:80,cjjd:3}]);
 const next={...main,cjdm:"B"};
 const cached=sync([next],[],{mainComplete:false},old);
 assert.equal(cached.length,1);assert.equal(cached[0].score,"80");assert.equal(cached[0].scoreFromCache,true);
 assert.equal(calculateWeightedGpa(cached).includedCount,0);
 const fresh=sync([{...next,zcj:90,cjjd:4}],[],{},cached);
 assert.equal(fresh.length,1);assert.equal(fresh[0].score,"90");
 for(const change of [{ksxzmc:"补考"},{kcmc:"另一门课"},{xf:2},{isactive:0},{cjbzmc:"作废"},{jhlxdm:"02"}])
   assert.notEqual(sync([{...next,...change}],[],{mainComplete:false},old)[0].score,"80");
 assert.notEqual(sync([next,{...next,cjdm:"C"}],[],{mainComplete:false},old)[0].score,"80");
});

test("安卓五门课：有分项缺总分仅4.5学分参与，完整占比为估算，正式分可补全",()=>{
 const rows=["工程管理","机械制造基础","工业互联网与大数据","香港历史与文化","机器人技术"].map((kcmc,i)=>({
   kcmc,kcbh:"C"+i,cjdm:"D"+i,xnxqdm:"202601",xf:[1.5,2.5,2,1.5,2][i],zcj:["",78,92,"",""][i],cjjd:["",2.8,4.2,"",""][i]}));
 const parts=rows.map((r,i)=>({...r,cj1:[82.46,85,100,100,95.3][i],cj2:i===3?90:"",cj4:[76,75,90,96,78.5][i]}));
 const initial=sync(rows,parts);
 assert.deepEqual(initial.map(r=>r.score),["","78","92","",""]);
 assert.equal(calculateWeightedGpa(initial).credits,4.5);
 assert.equal(calculateWeightedGpa(initial).gpa.toFixed(3),"3.422");
 const estimated=sync(rows,parts.map((r,i)=>({...r,bl1:i===3?20:40,bl2:i===3?20:0,bl4:60})));
 assert.deepEqual(estimated.map(r=>r.score),["79","78","92","96","85"]);
 assert.equal(calculateWeightedGpa(estimated).credits,4.5);
 const official=sync(rows,parts.map((r,i)=>({...r,zcj:[80,78,92,96,85][i]})),{},estimated);
 assert.equal(calculateWeightedGpa(official).credits,9.5);
 assert.equal(official[0].score,"80");
});
test("鸿蒙六门课：三门缺分时不误计，查卷补全同号和变号，不覆盖评教限制",()=>{
 const rows=["工程管理","传感器技术及应用实验","传感器技术及应用","光电检测技术","皮肤护理基础知识","误差理论与数据处理"].map((kcmc,i)=>({
   kcmc,kcbh:"H"+i,cjdm:"D"+i,xnxqdm:"202601",xf:[1.5,.5,2.5,2,1.5,1.5][i],zcj:["","中等",83,82,"",""][i],cjjd:["",2.5,3.3,3.2,"",""][i]}));
 assert.equal(calculateWeightedGpa(sync(rows)).credits,5);
 const parts=rows.map((r,i)=>({...r,cjdm:i===4?"NEW":r.cjdm,zcj:r.zcj||80}));
 assert.equal(calculateWeightedGpa(sync(rows,parts)).credits,9.5);
 rows[0].zcj="未评教";
 assert.equal(sync(rows,parts)[0].gradeStatus,"evaluation");
});
test("分项占比缺项不推算，明确零分零占比的占位项不影响有效分项",()=>{
 const d={...detail,zcj:"",cj1:82.46,bl1:40,cj4:76,bl4:60};
 assert.equal(sync([main],[{...d,cj2:0,bl2:0}])[0].score,"79");
 assert.equal(sync([main],[{...d,bl2:10}])[0].score,"");
});

test("已保存80分优先于87分估算，重复缺分和重启后仍保留，新正式分替换历史分",()=>{
 const prior=sync([{...main,zcj:80,cjjd:3}]);
 const part={...main,cj1:90,bl1:40,cj4:85,bl4:60};
 assert.equal(sync([main],[part])[0].score,"87");
 for(const id of ["A","B"]){
   const next={...main,cjdm:id};
   const history=normalizeGrades(sync([next],[{...part,cjdm:id}],{mainComplete:false},prior));
   assert.equal(history[0].score,"80");assert.equal(history[0].gradeStatus,"cached");
   assert.equal(history[0].gpa,3);assert.equal(calculateWeightedGpa(history).credits,0);
   const blank=normalizeGrades(sync([next],[],{mainComplete:false},history));
   assert.equal(blank[0].score,"80");
   assert.equal(sync([{...next,zcj:92,cjjd:4.2}],[],{},blank)[0].score,"92");
   assert.notEqual(sync([{...next,cjbzmc:"已撤销"}],[],{},blank)[0].score,"80");
 }
});
test("明确1%不是100%，百分号和小数单位在缓存往返后不混淆",()=>{
 for(const ratio of ["1%","1％"]){
   const rows=sync([main],[{...main,cj1:99,bl1:ratio}]);
   assert.equal(rows[0].score,"");assert.equal(normalizeGrades(rows)[0].score,"");
 }
 for(const [bl1,bl4] of [[0.4,0.6],["40%","60％"],[40,60]])
   assert.equal(sync([main],[{...main,cj1:90,bl1,cj4:85,bl4}])[0].score,"87");
});
test("同一成绩编号跨学期重复，反序返回仍各自补分，不相互覆盖",()=>{
 const prior={...main,xnxqdm:"202502"};
 const got=sync([main,prior],[{...prior,zcj:75,cj1:60},{...main,zcj:80,cj1:90}]);
 assert.deepEqual(got.map(g=>[g.termCode,g.score,g.splits[0]?.score]),[["202601","80","90"],["202502","75","60"]]);
});

test("缺少期末分、记录换号且两端空分时保留同一考试的官方成绩",()=>{
  for(const d of [{...base,cj1:90,bl1:40,bl4:60,cj4:""},{...base,cjdm:456}]){
    const rows=sync([d],[d],{},old);
    assert.equal(rows.length,1);
    assert.equal(rows[0].score,"85");
    assert.equal(rows[0].scoreFromCache,true);
    assert.equal(normalizeGrades(rows)[0].score,"85");
    assert.equal(normalizeGrades(rows)[0].matchedCachedScore,true);
  }
  const revoked={...base,cjdm:456,isactive:0};
  assert.notEqual(sync([revoked],[revoked],{},old)[0].score,"85");
});
