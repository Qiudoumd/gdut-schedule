package edu.gdut.schedule;

import android.content.Context;
import android.content.SharedPreferences;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Shared by login, hidden academic readers and the HTTP clients. Never stores query strings. */
final class SchoolGuard {
    static final String BASE = "https://jxfw.gdut.edu.cn";
    static final String LOGIN = BASE + "/login!welcome.action";
    static final String PLAN = BASE + "/xsjxjhxx!xsjxjhList.action";
    static final String COURSES = BASE + "/xsjxjhxx!jxjhKc.action";
    static final String CET = BASE + "/xskjcjxx!kjcjList.action";
    private static final long FIVE_MIN = 300_000L;
    private static final Pattern END = Pattern.compile("直到[:：]?(\\d{4}-\\d{2}-\\d{2})(\\d{2}:\\d{2}:\\d{2})");
    private static final Pattern DURATION = Pattern.compile("(\\d{1,4})分钟");
    // Keep the local threshold separate from the school's explicit retry deadline.
    private static final long BURST_MS=60_000L;
    private static final Pattern MISSING=Pattern.compile("(?i)\\b404\\s*[-:：]?\\s*not\\s*found\\b|(?:访问的|请求的|该)?页(?:面)?不存在|页面未找到");
    private static final Pattern JSON_ERROR=Pattern.compile(
        "(?i)\"(?:message|msg|error|errorMessage|status|statusCode)\"\\s*:\\s*(?:\"([^\"\\r\\n]{0,512})\"|(404)(?=\\s*[,}]))");
    static boolean missingPage(String body) {
        if(body==null)return false;
        String text=body.trim();
        if(text.startsWith("{") || text.startsWith("[")){
            // Only inspect explicit error fields. A course or a room may contain 404.
            Matcher fields=JSON_ERROR.matcher(text);
            while(fields.find()){
                if(fields.group(2)!=null)return true;
                String message=fields.group(1);
                if(MISSING.matcher(message).find() || message.trim().equals("404"))return true;
            }
            return false;
        }
        if(text.startsWith("<")){
            if(Pattern.compile("(?is)<(?:title|h1)[^>]*>[^<]{0,60}\\b404\\b").matcher(text).find())return true;
            text=text.replaceAll("(?is)<(?:script|style)\\b[^>]*>.*?</(?:script|style)>","")
                .replaceAll("<[^>]{0,256}>"," ").replace("&nbsp;"," ");
        }
        return MISSING.matcher(text.replaceAll("\\s+"," ")).find();
    }
    // Return only an error marker or the restriction notice from the school page.
    static final String NOTICE_JS = "(d=>{const t=((d.body&&d.body.innerText)||'').replace(/\\s/g,'');"
        + "const i=t.search(/多次访问不存在页面|禁止访问系统|访问过于频繁|访问频率过高/);"
        + "if(i>=0)return t.slice(i,i+140);"
        + "return /\\b404\\b/.test(d.title||'')||/404[-:：]?notfound|页面不存在|页面未找到/i.test(t)?'404 Not Found':''})";

    static final class Pause extends IllegalStateException {
        Pause(String message) { super(message); }
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("school_request_pause", Context.MODE_PRIVATE);
    }
    private static String endpoint(String address) {
        try {
            URL url = new URL(address);
            if ("jxfw.gdut.edu.cn".equalsIgnoreCase(url.getHost())) return url.getPath();
        } catch (Exception ignored) {}
        return "";
    }

    static synchronized String warning(Context c, String address) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis();
        long all = p.getLong("all",0);
        long local = p.getLong(endpoint(address),0);
        if (Math.max(all,local)<=now) return null;
        String reason = all>now ? "教务访问暂受限" : "教务页面不可用（HTTP 404）";
        return reason + "，请在 " + android.text.format.DateFormat.format("HH:mm:ss", all>now?all:local) + " 后重试";
    }

    static void check(Context c, String address) {
        String message = warning(c,address);
        if (message!=null) throw new Pause(message);
    }

    static long noticeEnd(String raw, long now) {
        if (raw==null || raw.isEmpty()) return 0;
        if (raw.startsWith("[") && !raw.contains("禁止访问系统") && !raw.contains("不存在页面")
                && !raw.contains("访问过于频繁") && !raw.contains("访问频率过高")) return 0;
        String text = raw.replaceAll("<[^>]{0,256}>","").replaceAll("\\s|&nbsp;|　","");
        if (!(text.contains("多次访问不存在页面") || text.contains("禁止访问系统")
              || text.contains("访问过于频繁") || text.contains("访问频率过高"))) return 0;
        Matcher end = END.matcher(text);
        if (end.find()) {
            java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss",java.util.Locale.US);
            fmt.setTimeZone(java.util.TimeZone.getTimeZone("Asia/Shanghai"));
            fmt.setLenient(false);
            try {
                long until = fmt.parse(end.group(1)+" "+end.group(2)).getTime();
                if (until>now) return until+1000;
            } catch (java.text.ParseException ignored) {}
        }
        Matcher duration=DURATION.matcher(text);
        return now+(duration.find()?Math.max(1,Integer.parseInt(duration.group(1)))*60000L:FIVE_MIN);
    }

    static synchronized void pauseParent(Context c,String child,String parent){
        SharedPreferences p=prefs(c);
        long end=p.getLong(endpoint(child),0);
        if(end>p.getLong(endpoint(parent),0))p.edit().putLong(endpoint(parent),end).apply();
    }

    static synchronized void report(Context c, String url, int status, String body, String retryAfter) {
        String path=endpoint(url);
        if (path.isEmpty()) return;
        long now=System.currentTimeMillis();
        long until=noticeEnd(body,now);
        String key="all";
        if (status==200 && missingPage(body)) status=404;
        if (until==0 && status==404) {
            SharedPreferences p=prefs(c);
            // HTTP status and error body can both report the same failure.
            if (p.getLong(path,0)>now) return;
            long last=p.getLong("lastMissing",0);
            until=now+FIVE_MIN;
            p.edit().putLong(path,until).putLong("lastMissing",now).apply();
            if (last<=0 || now-last>BURST_MS || last>now) return;
        }
        if (status==429 || status==403) until=Math.max(until,now+FIVE_MIN);
        if (retryAfter!=null && (status==503 || status==429 || status==403)) {
            try { until=Math.max(until,now+Math.min(2147483647L,Integer.parseInt(retryAfter.trim()))*1000L); }
            catch (NumberFormatException ignored) {
                try {
                    java.text.SimpleDateFormat httpDate = new java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss z",java.util.Locale.US);
                    until=Math.max(until,httpDate.parse(retryAfter).getTime());
                } catch (java.text.ParseException invalid) {}
            }
        }
        if (until>now) {
            SharedPreferences p=prefs(c);
            p.edit().putLong(key,Math.max(until,p.getLong(key,0))).apply();
        }
    }
}
