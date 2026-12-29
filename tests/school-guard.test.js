import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,existsSync,readdirSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
const dir="native-android/src/edu/gdut/schedule/";
const main=readFileSync(dir+"MainActivity.java","utf8");
const guard=readFileSync(dir+"SchoolGuard.java","utf8");
const app=readFileSync("app/src/app.js","utf8");
test("成绩手动刷新不联动重复导入，失效刷新地址不再调用，登录和读取共享限制",()=>{
 assert.doesNotMatch(app.slice(app.indexOf("let pendingGradeSync;"),app.indexOf("async function fetchFromWebView")),/importAll|syncCreditAudit/);
 assert.doesNotMatch(main,/xxzyxx!reGet/);
 assert.match(main,/SchoolGuard\.check\(this,address\)[^]*?target\.openConnection/);
 assert.match(readFileSync(dir+"LoginActivity.java","utf8"),/SchoolGuard\.NOTICE_JS/);
 const css=readFileSync("app/src/native-google.css","utf8");
 assert.doesNotMatch(css,/html\[data-theme="dark"\] html\[data-theme="dark"\] #release-sheet/);
 assert.match(css,/html\[data-theme="dark"\] #release-sheet \.n-item i\{background:#2d3543/);
});
test("原生请求回归：404 只发一次、限制页与 Retry-After 跨接口暂停、异常总数不影响下一轮",t=>{
 const exe=process.platform==="win32"?"java.exe":"java",root="tools/build/jdk";
 const local=existsSync(root)?readdirSync(root).map(d=>join(root,d,"bin",exe)).find(p=>existsSync(p)):null;
 const java=local||exe;
 if(spawnSync(java,["-version"]).error)return t.skip("需安装 JDK");
 const tmp=mkdtempSync(join(tmpdir(),"gdut-offline-"));
 try{
 const code='import java.util.*;\n'+guard.slice(guard.indexOf("import java.net.URL;")).replace("final class SchoolGuard","class SchoolGuard").replace("android.text.format.DateFormat.format","FakeDate.format");
 const start=main.indexOf("    private static boolean isMaskedGradeScore"),end=main.indexOf("    private void repairGradeTerms",start);
 assert.ok(start>0&&end>start);
 const fake= String.raw`
class Check extends Context {
 static class android{static class os{static class SystemClock{static long elapsedRealtime(){return 0;}}}}
 static class org{static class json{static class JSONException extends RuntimeException{}}}
 static class Ticket{boolean cancelled;}ThreadLocal<Ticket> detailContext=new ThreadLocal<>();
 static class JSONArray extends ArrayList<JSONObject>{
  int length(){return size();}void put(JSONObject r){add(r);}JSONObject optJSONObject(int i){return get(i);}
 }
 static class JSONObject extends HashMap<String,Object>{
  boolean isNull(String k){return get(k)==null;}Object opt(String k){return get(k);}
  String optString(String k){return (String)getOrDefault(k,"");}
  JSONArray optJSONArray(String k){return (JSONArray)get(k);}boolean optBoolean(String k,boolean v){return v;}
  int optInt(String k,int n){return (Integer)getOrDefault(k,n);}
 }
 int calls;boolean fail=true;
 String SESSION_EXPIRED_MESSAGE="expired",GRADE_DETAIL_API=SchoolGuard.BASE+"/detail",GRADE_API=SchoolGuard.BASE+"/main";
 String requestPost(String api,String body){
   SchoolGuard.check(this,api);calls++;
   if(fail){SchoolGuard.report(this,api,404,null,null);SchoolGuard.check(this,api);}
   return body;
 }
 JSONObject parseJsonObjectResponse(String body){
   JSONObject result=new JSONObject();JSONArray rows=new JSONArray();
   boolean first=body.contains("sort=xnxqdm");
   result.put("total",first?100:2);result.put("rows",rows);
   if(body.contains("page=1&"))for(int i=0;i<(first?1:2);i++){JSONObject r=new JSONObject();r.put("kcmc","C"+i);r.put("cjdm","id"+i);rows.put(r);}
   return result;
 }
`+main.slice(start,end)+String.raw`
 public static void main(String[]args){
   Check isolated=new Check();
   SchoolGuard.report(isolated,SchoolGuard.COURSES,404,null,null);
   SchoolGuard.pauseParent(isolated,SchoolGuard.COURSES,SchoolGuard.PLAN);
   SchoolGuard.report(isolated,SchoolGuard.COURSES,404,null,null);
   if(SchoolGuard.warning(isolated,SchoolGuard.CET)!=null)throw new AssertionError("same failure counted twice");
   isolated.p.putLong("lastMissing",System.currentTimeMillis()-61000);
   SchoolGuard.report(isolated,SchoolGuard.CET,404,null,null);
   if(SchoolGuard.warning(isolated,SchoolGuard.LOGIN)!=null)throw new AssertionError("stale burst");
   Check multi=new Check();
   int sent=0;
   for(String api:new String[]{multi.GRADE_API,multi.GRADE_DETAIL_API,SchoolGuard.CET,SchoolGuard.PLAN,SchoolGuard.COURSES}){
     if(SchoolGuard.warning(multi,api)==null){sent++;SchoolGuard.report(multi,api,404,null,null);}
   }
   if(sent!=2||SchoolGuard.warning(multi,SchoolGuard.LOGIN)==null)throw new AssertionError("multi-path guard");
   for(String msg:new String[]{"<html><title>404 Not Found</title></html>","<html><body>404 Not Found</body></html>","<body>您访问的页面不存在</body>","404 Not Found"}){
     Check h=new Check();SchoolGuard.report(h,h.GRADE_API,200,msg,null);
     if(SchoolGuard.warning(h,h.GRADE_API)==null)throw new AssertionError("missing page "+msg);
   }
   Check good=new Check();SchoolGuard.report(good,good.GRADE_API,200,"{\"rows\":[{\"code\":404}]}",null);
   if(SchoolGuard.warning(good,good.GRADE_API)!=null)throw new AssertionError("false positive");
   Check json=new Check();
   SchoolGuard.report(json,json.GRADE_API,200,"{\"success\":false,\"message\":\"页面不存在\"}",null);
   if(SchoolGuard.warning(json,json.GRADE_API)==null)throw new AssertionError("JSON 404");
   json.readGrades(false,"","",10);
   if(json.calls!=0)throw new AssertionError("JSON repeated");
   Check c=new Check();
   GradePageSet a=c.readGrades(false,"","",10);
   if(c.calls!=1||a.pause==null)throw new AssertionError("404");
   c.readGrades(false,"","",10);
   if(c.calls!=1)throw new AssertionError("cooldown");
   c.fail=false;
   GradePageSet b=c.readGrades(true,"","",10);
   if(b.expected!=2||!b.complete||b.rows.length()!=2)throw new AssertionError("pagination");
   long end=java.time.Instant.parse("2026-12-29T12:45:49Z").toEpochMilli();
   String msg="因您多次访问不存在页面，现禁止访问系统<b>5分钟</b> 直到：2026-12-29 20:45:49";
   if(SchoolGuard.noticeEnd(msg,end-60000)!=end+1000)throw new AssertionError("time");
   SchoolGuard.report(c,c.GRADE_DETAIL_API,200,"禁止访问系统5分钟",null);
   if(SchoolGuard.warning(c,SchoolGuard.LOGIN)==null||SchoolGuard.warning(c,SchoolGuard.CET)==null)
     throw new AssertionError("global");
   long now=System.currentTimeMillis();
   SchoolGuard.report(c,c.GRADE_API,429,null,"600");
   if(c.p.getLong("all",0)<now+600000)throw new AssertionError("retry");
 }
}
class Context{
 static final int MODE_PRIVATE=0;SharedPreferences p=new SharedPreferences();
 SharedPreferences getSharedPreferences(String key,int mode){return p;}
}
class SharedPreferences extends HashMap<String,Long>{
 long getLong(String k,long v){return getOrDefault(k,v);}
 SharedPreferences edit(){return this;}SharedPreferences putLong(String k,long v){put(k,v);return this;}void apply(){}
}
class FakeDate{static String format(String f,long t){return "";}}
`;
 const file=join(tmp,"Check.java");
 writeFileSync(file,code.slice(0,code.indexOf("/**"))+fake.slice(fake.indexOf("class Check"))+code.slice(code.indexOf("/**")));
 const r=spawnSync(java,["-Dfile.encoding=UTF-8",file],{encoding:"utf8",timeout:30000});
 assert.equal(r.status,0,r.stderr||String(r.error));
 }finally{rmSync(tmp,{recursive:true,force:true});}
});
