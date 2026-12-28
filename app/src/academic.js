import { gradeProgramTrack, isPassedCreditGrade } from "./grades.js";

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
  const date=field(/^(考试时间|考试日期|考次|考试年月|考试批次|考试学期|学年学期|考试年度|考试场次)$/);
  const match=(date||name).match(/((?:19|20)\d{2})[年.\/ -]?(0?[1-9]|1[012])(?=月|[^\d]|$)/);
  const order=match?Number(match[1])*100+Number(match[2]):0;
  const scoreText=field(/^(笔试总分|总成绩|总分|笔试成绩)$/)||field(/^(成绩|考试成绩|分数)$/);
  const score=/^\d{1,3}(\.\d+)?分?$/.test(scoreText)?parseFloat(scoreText):null;
  const oral=/口试|口语考试/.test(name);
  const id=field(/^(准考证号|成绩报告单编号|考试编号)$/);
  const parts=row.map((v,i)=>[cols[i],v]).filter(([h,v])=>v!==""&&/听力|阅读|写作|翻译|综合|口语/.test(h));
  // Only merge distinct exports when a stable attempt identifier is available.
  const identity=id||((order&&date)?date:JSON.stringify(row));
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
  if (kind!=="cet") return {...next,rows:[...new Map(next.rows.map(r=>[JSON.stringify(r),r])).values()]};
  const cols=[...next.cols];
  const prior=old && old.owner===next.owner && (next.owner||sameSession) ? old:null;
  if(prior)for(const h of prior.cols)if(!cols.includes(h))cols.push(h);
  const byAttempt=new Map();
  for(const table of [prior,next]){
    if(!table)continue;
    for(const raw of table.rows){
      const a=cetAttempt(table.cols,raw);
      if(!a)continue;
      const row=cols.map((h,i)=>table.cols[i]===h?raw[i]:raw[table.cols.indexOf(h)]??"");
      const prev=byAttempt.get(a.key);
      if(prev){
        const saved=cetAttempt(cols,prev);
        if(saved?.score!=null&&a.score===null)continue;
        for(let i=0;i<cols.length;i++)if(!row[i])row[i]=prev[i];
      }
      byAttempt.set(a.key,row);
    }
  }
  return {...next,cols,rows:[...byAttempt.values()]};
}

// A missing course, a similar title or a substitute candidate is not evidence of credit.
export function studyPlans(table,grades=[],courses=[],options={}) {
  const groups=new Map();
  const norm=v=>String(v??"").normalize("NFKC").replace(/\s+/g,"").toUpperCase();
  const keyFor=(name,credit)=>JSON.stringify([norm(name),Number(credit)]);
  const counts=new Map(),owners=new Map();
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
    counts.set(key,(counts.get(key)||0)+1);
    const code=norm(get(/^课程(编号|代码|号)$/));
    const name=norm(get(/^课程名(称)?$/));
    const ident=identity(get),track=trackOf(ident);
    const id=JSON.stringify([...ident,code||key]);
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
    const label=[type,plan].filter(Boolean).join(" · ")||"教务学习计划";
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
    const unique=credits>0&&counts.get(keyFor(name,credits))===1;
    const attempts=track?grades.filter(g=>{
      const explicit=/主修|辅修/.test(g.planName||"")||/^(01|02|1|2)$/.test(g.planCode||"")||/^辅修(专业)?$/.test(g.studyMode||"");
      if(explicit&&gradeProgramTrack(g)!==track)return false;
      const prefix=explicit?track:"";
      const gradeCode=norm(g.courseCode);
      if(code&&gradeCode===code)return owners.get(prefix+"#"+code)?.size===1;
      if(approved&&alt&&gradeCode===norm(alt))return true;
      return (!code||!gradeCode)&&unique&&norm(g.course)===norm(name)&&g.credit===credits;
    }).sort((a,b)=>(b.termSortKey||0)-(a.termSortKey||0)):[];
    const passed=attempts.some(g=>g.scoreSource!=="estimated"&&isPassedCreditGrade(g)&&
      (g.gpa>0||Number(g.score)>=60||/^(优秀|优|良好|良|中等|中|及格|合格|通过|免修)$/.test(g.score)));
    const scheduledCourses=courses.filter(c=>{
      const prefix=c.programTrack||"";
      if(prefix&&prefix!==track)return false;
      const scheduled=norm(c.courseCode);
      if(code&&scheduled)return scheduled===code&&owners.get(prefix+"#"+code)?.size===1;
      return norm(c.name)===norm(name)&&owners.get(prefix+":"+norm(name))?.size===1;
    });
    const state=/^(已修|通过|已通过|已完成|已获学分|已认定|是|免修通过)$/.test(status)?1:
      /^(在修|修读中|正在修读|重修中)$/.test(status)?2:
      passed?1:scheduledCourses.length?2:elective?4:options.unavailable&&!/^(未修|待修|未通过)$/.test(status)?5:3;
    const key=code||JSON.stringify([name,term,nature,credit]);
    const prior=entries.get(key);
    if(!prior||state<prior.state)entries.set(key,{name,code,term,nature:natureLabel,credits,state,alt,approved,status,category,attempts,scheduledCourses});
  }
  return [...groups].map(([label,group])=>{
    const items=[...group.values()];
    const sum=rows=>Number(rows.reduce((s,x)=>s+(x.credits??0),0).toFixed(3));
    return {label,items,total:sum(items),current:sum(items.filter(x=>x.state===2)),done:sum(items.filter(x=>x.state===1))};
  });
}
