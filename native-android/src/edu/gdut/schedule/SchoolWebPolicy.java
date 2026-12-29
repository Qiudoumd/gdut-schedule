package edu.gdut.schedule;

import android.content.Context;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.util.Map;

final class SchoolWebPolicy {
    // WebView also issues XHR and iframe requests after the main page has loaded.
    static WebResourceResponse intercept(Context context, WebResourceRequest request) {
        String url=request.getUrl().toString();
        if(!url.startsWith(SchoolGuard.BASE+"/") || SchoolGuard.warning(context,url)==null)return null;
        return new WebResourceResponse("text/plain","UTF-8",503,"Local pause",null,new ByteArrayInputStream(new byte[0]));
    }

    static void record(Context context, WebResourceRequest request, WebResourceResponse response, String parent) {
        String address=request.getUrl().toString();
        if(!address.startsWith(SchoolGuard.BASE+"/") || "Local pause".equals(response.getReasonPhrase())) return;
        int status=response.getStatusCode();
        String path=request.getUrl().getPath();
        if(!request.isForMainFrame() && (path==null || !path.endsWith(".action")) && status!=429)return;
        String retry=null;
        if(response.getResponseHeaders()!=null)for(Map.Entry<String,String> h:response.getResponseHeaders().entrySet())
            if("Retry-After".equalsIgnoreCase(h.getKey()))retry=h.getValue();
        SchoolGuard.report(context,address,status,null,retry);
        // Pause the parent too, without counting its child's failure a second time.
        if(status==404)SchoolGuard.pauseParent(context,address,parent);
    }
}
