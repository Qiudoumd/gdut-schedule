import { gradeProgramTrack, isGradeEffective, isPassedCreditGrade } from "./grades.js";

function academicCell(cols,row,re) {
  return String(row[cols.findIndex(h=>re.test(String(h).replace(/\s/g,"")))] ?? "").trim();
}

function cetAttempt(cols,row) {
  const field=re=>academicCell(cols,row,re);
  const name=field(/^(考试名称|考试项目|考级名称|考级课程|等级名称|语种|考试类型|考试等级|科目名称|等级)$/);
  const label=(name+" "+row.join(" ")).toUpperCase();
  if (/日语|法语|俄语|德语|计算机/.test(name)) return null;
  const level=/六级|CET[- ]?6/.test(label)?6:/四级|CET[- ]?4/.test(label)?4:null;
  if (!level) return null;
  const date=field(/^(考试时间|考试日期|考次|考试年月|考试批次|考试场次)$/)
    ||field(/^(考试学期|学年学期|考试年度)$/);
  const compact=date.match(/^((?:19|20)\d{2})(0[1-9]|1[012])([0-3]\d)(?:\D|$)/);
  const term=date.match(/((?:19|20)\d{2})\s*(春|秋)/);
  const academic=date.match(/(20\d{2})\s*[-—/]\s*20\d{2}.*第?([一二12])学期/);
  const match=compact||(date||name).match(/((?:19|20)\d{2})[年.\/ -]?(0?[1-9]|1[012])(?=月|[^\d]|$)/);
  const order=academic ? Number(academic[1])*100+(/[二2]/.test(academic[2])?106:12)
    :term ? Number(term[1])*100+(term[2]==="春"?6:12)
    :match?Number(match[1])*100+Number(match[2]):0;
  const scoreText=field(/^(笔试总分|总成绩|总分|笔试成绩)$/)||field(/^(成绩|考试成绩|分数)$/);
  const score=/^\d{1,3}(\.\d+)?分?$/.test(scoreText)?parseFloat(scoreText):null;
  const oral=/口试|口语考试/.test(name);
  const id=field(/^(准考证号|成绩报告单编号|考试编号)$/);
  const parts=row.map((v,i)=>[cols[i],v]).filter(([h,v])=>v!==""&&/听力|阅读|写作|翻译|综合|口语/.test(h));
  // Only merge distinct exports when a stable attempt identifier is available.
  const identity=id||((order&&date)?order:JSON.stringify(row));
  return {level,date,order,oral,score:!oral&&score!==null&&score<=710?score:null,
    scoreText,parts,row,key:JSON.stringify([level,oral,identity])};
}

export function cetHistory(table,level) {
  const entries=table.rows.map(row=>cetAttempt(table.cols,row)).filter(a=>a?.level===level)
    .sort((a,b)=>b.order-a.order);
  const written=entries.filter(a=>!a.oral);
  const best=written.filter(a=>a.score!==null).sort((a,b)=>b.score-a.score)[0]||null;
  return {entries,best,latest:written[0]?.order?written[0]:null};
}

export function mergeAcademicRows(kind,old,next,sameSession=false) {
  if (kind!=="cet") {
    const index=next.cols.findIndex(h=>/^课程名(称)?$/.test(String(h).replace(/\s/g,"")));
    const rows=next.rows.filter(row=>{
      if(!Array.isArray(row))return false;
      if(index<0)return true;
      const name=String(row[index]??"").replace(/\s/g,"");
      return name && !/^(课程名(称)?|合计|小计|总计)$/.test(name);
    });
    return {...next,rows:[...new Map(rows.map(r=>[JSON.stringify(r),r])).values()]};
  }
  const canonical=h=>{
    const label=String(h).replace(/\s/g,"");
    if(/^(考试名称|考试项目|考级名称|考级课程|等级名称|考试类型|科目名称)$/.test(label))return "考级课程";
    if(/^(考试时间|考试日期|考试年月)$/.test(label))return "考试时间";
    if(/^(笔试总分|总成绩|总分|笔试成绩|成绩|考试成绩|分数)$/.test(label))return "总成绩";
    return label;
  };
  const cols=[...new Set(next.cols.map(canonical))];
  const prior=old && old.owner===next.owner && (next.owner||sameSession) ? old:null;
  if(prior)for(const h of prior.cols)if(!cols.includes(canonical(h)))cols.push(canonical(h));
  const byAttempt=new Map();
  for(const table of [prior,next]){
    if(!table)continue;
    for(const raw of table.rows){
      const a=cetAttempt(table.cols,raw);
      if(!a)continue;
      const row=cols.map(h=>raw[table.cols.findIndex(c=>canonical(c)===h)]??"");
      const prev=byAttempt.get(a.key);
      if(prev){
        const saved=cetAttempt(cols,prev);
        if(saved?.score!=null&&a.score===null&&!a.scoreText)continue;
        for(let i=0;i<cols.length;i++)if(!row[i])row[i]=prev[i];
      }
      byAttempt.set(a.key,row);
    }
  }
  return {...next,cols,rows:[...byAttempt.values()]};
}

// A missing course, a similar title or a substitute candidate is not evidence of credit.
export function studyPlans(table,grades=[],courses=[],options={}) {
  table=mergeAcademicRows("plan",null,table);
  const groups=new Map();
  const norm=v=>String(v??"").normalize("NFKC").replace(/\s+/g,"").toUpperCase();
  const keyFor=(name,credit)=>JSON.stringify([norm(name),Number(credit)]);
  const counts=new Map(),owners=new Map(),versions=new Map();
  const identity=get=>[get(/^(计划类型|培养类型|修读类型|主辅修|专业类型)$/),get(/^(培养计划名称|专业名称|计划名称|培养方案|培养计划|专业)$/)];
  const trackOf=([type,plan])=>/辅修/.test(type+plan)?"minor":
    (/主修/.test(type+plan)||type==="培养方案"&&!/双学位|第二专业|微专业/.test(plan))?"major":"";
  function register(key,id){
    if(!owners.has(key))owners.set(key,new Set());
    owners.get(key).add(id);
  }
  for(const row of table.rows){
    const get=re=>academicCell(table.cols,row,re);
    const key=keyFor(get(/^课程名(称)?$/),get(/^学分$/));

    const code=norm(get(/^课程(编号|代码|号)$/));
    const name=norm(get(/^课程名(称)?$/));
    const ident=identity(get),track=trackOf(ident);
    const version=get(/^计划编号$/);
    const group=JSON.stringify(ident);
    if(!versions.has(group))versions.set(group,new Set());
    versions.get(group).add(version);
    // Suggested terms are alternatives only for the same course in one plan.
    const id=JSON.stringify([...ident,version,code,key,
      code?"":get(/^(开课学期|建议学期|学期)$/),get(/^模块方向$/)]);
    if(!counts.has(key))counts.set(key,new Set());
    counts.get(key).add(id);
    for(const prefix of new Set(["",track])){
      if(code)register(prefix+"#"+code,id);
      if(name)register(prefix+":"+name,id);
    }
  }
  for(const row of table.rows){
    const get=re=>academicCell(table.cols,row,re);
    const name=get(/^课程名(称)?$/);
    if(!name||/^(合计|小计|总计)$/.test(name))continue;
    const [type,plan]=identity(get);
    const track=trackOf([type,plan]);
    const version=versions.get(JSON.stringify([type,plan]))?.size>1?get(/^计划编号$/):"";
    const label=[type,plan,version].filter(Boolean).join(" · ")||"教务学习计划";
    if(!groups.has(label))groups.set(label,new Map());
    const entries=groups.get(label);
    const code=norm(get(/^课程(编号|代码|号)$/));
    const term=get(/^(开课学期|建议学期|学期)$/);
    const nature=get(/^(课程性质|课程类别|修读性质)$/);
    const category=get(/^课程分类$/);
    const desc=nature+" "+category;
    const natureLabel=/必修/.test(nature)?"必修":/公选|公共选修|全校性公共选修/.test(desc)?"公共选修":/限选|限定选修/.test(desc)?"限选":/任选|任意选修/.test(desc)?"任选":nature||category;
    const elective=/选修|任选|限选|公选/.test(desc)&&natureLabel!=="必修";
    const credit=get(/^学分$/);
    const credits=/^\d+(\.\d+)?$/.test(credit)?Number(credit):null;
    const status=get(/^(修读状态|修读情况|完成情况|是否通过|是否已修|状态|是否获得学分)$/);
    const alt=get(/^(替代课程代码|替代课程编号|替代课程号)$/);
    const approved=/^(已认定|已通过|通过|是)$/.test(get(/^(替代认定|替代状态|认定状态)$/));
    const unique=credits>0&&counts.get(keyFor(name,credits))?.size===1;
    const attempts=track?grades.filter(g=>{
      const explicit=/主修|辅修/.test(g.planName||"")||/^(01|02|1|2)$/.test(g.planCode||"")||/^辅修(专业)?$/.test(g.studyMode||"");
      if(explicit&&gradeProgramTrack(g)!==track)return false;
      const prefix=explicit?track:"";
      const gradeCode=norm(g.courseCode);
      if(code&&gradeCode===code)return owners.get(prefix+"#"+code)?.size===1 &&
        (!norm(g.course)||norm(g.course)===norm(name)) &&
        (credits==null||g.credit==null||Number(g.credit)===credits);
      if(approved&&alt&&gradeCode===norm(alt))return true;
      return (!code||!gradeCode)&&unique&&norm(g.course)===norm(name)&&g.credit===credits;
    }).sort((a,b)=>(b.termSortKey||0)-(a.termSortKey||0)):[];
    // A matched prior official result can support the plan without entering live GPA.
    const passed=attempts.some(g=>g.scoreSource!=="estimated"&&isPassedCreditGrade(
      g.matchedCachedScore && g.scoreFromCache && g.gradeStatus==="cached" && g.scoreCode && !g.detailOnly
        ? {...g,scoreFromCache:false} : g)&&
      (g.gpa>0||Number(g.score)>=60||/^(优秀|优|良好|良|中等|中|及格|合格|通过|免修)$/.test(g.score)));
    const scheduledCourses=courses.filter(c=>{
      const prefix=c.programTrack||"";
      if(prefix&&prefix!==track)return false;
      const scheduled=norm(c.courseCode);
      if(code&&scheduled)return scheduled===code&&(!norm(c.name)||norm(c.name)===norm(name))&&owners.get(prefix+"#"+code)?.size===1;
      return norm(c.name)===norm(name)&&owners.get(prefix+":"+norm(name))?.size===1;
    });
    const failed=/^(未通过|不通过|不及格|未获学分|未修|待修|否)$/.test(status);
    const graded=attempts.some(g=>isGradeEffective(g)
      && (!options.termCode||!g.termCode||g.termCode===options.termCode)
      && (/^(?:\d+(?:\.\d+)?|不及格|不合格|未通过|缺考|作弊)$/.test(String(g.score??""))));
    const current=scheduledCourses.some(c=>!options.week || !Number(c.week)||Number(c.week)>=options.week);
    const state=/^(已修|通过|已通过|已完成|已获学分|已认定|是|免修通过)$/.test(status)?1:
      /^(在修|修读中|正在修读|重修中)$/.test(status)?2:
      failed?3:passed?1:current&&!graded?2:scheduledCourses.length&&!graded?5:elective?4:options.unavailable&&!/^(未修|待修|未通过)$/.test(status)?5:3;
    const singleCourse=code && credits>0 && owners.get(track+"#"+code)?.size===1;
    const key=JSON.stringify([code,norm(name),singleCourse?"":term,credits,get(/^模块方向$/)]);
    const prior=entries.get(key);
    const entry={name,code,term,nature:natureLabel,credits,state,alt,approved,status,category,attempts,scheduledCourses};
    if(!prior)entries.set(key,entry);
    else {
      const preferred=state<prior.state?entry:prior;
      preferred.term=[...new Set([...prior.term.split("、"),term].filter(Boolean))].join("、");
      entries.set(key,preferred);
    }
  }
  return [...groups].map(([label,group])=>{
    const items=[...group.values()];
    const sum=rows=>Number(rows.reduce((s,x)=>s+(x.credits??0),0).toFixed(3));
    return {label,items,total:sum(items),current:sum(items.filter(x=>x.state===2)),done:sum(items.filter(x=>x.state===1))};
  });
}
