package edu.gdut.schedule;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.Display;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final String APP_URL = "file:///android_asset/public/index.html";
    private static final String APP_ORIGIN = "file:///android_asset/public/";
    private static final String BASE_URL = "https://jxfw.gdut.edu.cn";
    private static final String API_PREFIX = BASE_URL + "/xsgrkbcx!getKbRq.action?xnxqdm=";
    private static final String WEEK_PAGE_PREFIX = BASE_URL + "/xsgrkbcx!getXsgrbkList.action?xnxqdm=";
    private static final String EXAM_API = BASE_URL + "/xsksap!getDataList.action";
    private static final String GRADE_API = BASE_URL + "/xskccjxx!getDataList.action";
    private static final String GRADE_DETAIL_API = BASE_URL + "/xscjsq!getCjDataList.action";
    private static final String CLASSROOM_LIST_API = BASE_URL + "/xsgrkbcx!getQxkbDataList.action";
    private static final String CREDIT_AUDIT_API = BASE_URL + "/xxzyxx!xxzyList.action";
    private static final Pattern DEFAULT_WEEK =
        Pattern.compile("var\\s+val\\s*=\\s*''\\s*\\|\\|\\s*'(\\d{1,2})'");
    private static final int LOGIN_REQUEST = 3101;
    private static final int BACKGROUND_REQUEST = 3103;
    private static final int EXPORT_ICS_REQUEST = 3104;
    private static final int WIDGET_BG_REQUEST = 3105;
    private static final int CALENDAR_PERMISSION_REQUEST = 3106;
    private static final int EXPORT_BACKUP_REQUEST = 3107;
    private static final int IMPORT_BACKUP_REQUEST = 3108;
    private static final long MAX_BACKGROUND_BYTES = 80L * 1024L * 1024L;
    private static final long MAX_BACKGROUND_VIDEO_MS = 10_000L;
    private static final int MAX_RESPONSE_CHARS = 10_000_000;
    private static final String SESSION_EXPIRED_MESSAGE = "登录已过期，获取最新数据请重新登录";

    private volatile WebView webView;
    private FrameLayout rootContainer;
    private volatile boolean destroyed;
    private volatile boolean pageTrusted;
    private volatile boolean pageFinishedOnce;
    private Object backInvokedCallback;
    private final ExecutorService gradeWorkers = Executors.newFixedThreadPool(2);
    private static final class DetailRequest {
        volatile boolean cancelled;
        volatile HttpURLConnection active;
        void cancel() {
            cancelled = true;
            HttpURLConnection connection = active;
            if (connection != null) {
                // Some providers wait for a blocked read inside disconnect. Never stall the UI or the next refresh.
                new Thread(() -> {
                    try { connection.disconnect(); } catch (RuntimeException ignored) {}
                }, "grade-disconnect").start();
            }
        }
    }
    private final java.util.concurrent.atomic.AtomicReference<DetailRequest> activeDetail =
        new java.util.concurrent.atomic.AtomicReference<>();
    private final ThreadLocal<DetailRequest> detailContext = new ThreadLocal<>();
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private final ExecutorService parallelRequestExecutor = Executors.newFixedThreadPool(4);
    private final ExecutorService schedulerExecutor = Executors.newSingleThreadExecutor();
    private String pendingBackgroundRequestId;
    private String pendingWidgetBgRequestId;
    private String pendingIcsFilePath;
    private String pendingBackupFilePath;
    private String pendingBackupExportRequestId;
    private String pendingBackupImportRequestId;
    private String pendingCalendarAction;
    private String pendingCalendarPayload;
    private String pendingCalendarRequestId;
    private volatile java.util.concurrent.atomic.AtomicBoolean activeUpdateCancel;
    private volatile boolean pendingInstallAfterPermission;
    private volatile boolean pendingInstallFromNotification;
    private volatile boolean activityResumed;
    private volatile boolean updateDownloading;
    private String deferredEventName;
    private JSONObject deferredEventDetail;
    private boolean customBackgroundActive;
    private Boolean userDarkTheme;
    private boolean lastKeyboardOpen;
    private android.view.ViewTreeObserver.OnGlobalLayoutListener keyboardLayoutListener;
    private final Object backgroundFileLock = new Object();
    private final Object widgetFileLock = new Object();
    private final Runnable resumeRestoreTask =
        new Runnable() {
            @Override
            public void run() {
                if (destroyed) return;
                Context appContext = getApplicationContext();
                submitSchedulerTask(
                    () -> FocusScheduler.restoreIfDue(
                        appContext,
                        12L * 60L * 60L * 1000L
                    )
                );
            }
        };

    private void submitSchedulerTask(Runnable task) {
        if (destroyed || schedulerExecutor.isShutdown()) return;
        try {
            schedulerExecutor.execute(task);
        } catch (RejectedExecutionException ignored) {
            // Activity is tearing down; drop late scheduler work safely.
        }
    }

    private void submitTask(ExecutorService target, Runnable task) {
        if (destroyed || target == null || target.isShutdown()) return;
        try {
            target.execute(task);
        } catch (RejectedExecutionException ignored) {
            // Activity is tearing down; drop late background work safely.
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            pendingBackgroundRequestId = savedInstanceState.getString("pendingBackgroundRequestId");
            pendingWidgetBgRequestId = savedInstanceState.getString("pendingWidgetBgRequestId");
            pendingIcsFilePath = savedInstanceState.getString("pendingIcsFilePath");
            pendingBackupFilePath = savedInstanceState.getString("pendingBackupFilePath");
            pendingBackupExportRequestId = savedInstanceState.getString("pendingBackupExportRequestId");
            pendingBackupImportRequestId = savedInstanceState.getString("pendingBackupImportRequestId");
        }
        Intent launchIntent = getIntent();
        if (launchIntent != null
            && launchIntent.getBooleanExtra(AppUpdateHelper.EXTRA_INSTALL_PENDING_UPDATE, false)) {
            pendingInstallFromNotification = true;
            launchIntent.removeExtra(AppUpdateHelper.EXTRA_INSTALL_PENDING_UPDATE);
        } else if (!updateDownloading) {
            Context appContext = getApplicationContext();
            submitSchedulerTask(() -> AppUpdateHelper.cancelDownloadNotification(appContext));
        }
        configureWindow();
        configureWebView();
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(appSurfaceColor(isSystemDark()));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api35Insets.apply(
                rootContainer,
                () -> dialogOpen,
                (open, bottomPx) -> dispatchKeyboardState(open, dialogOpen ? 0 : bottomPx)
            );
        } else {
            keyboardLayoutListener = () -> {
                if (destroyed || rootContainer == null) return;
                android.graphics.Rect rect = new android.graphics.Rect();
                rootContainer.getWindowVisibleDisplayFrame(rect);
                int rootHeight = rootContainer.getRootView().getHeight();
                if (rootHeight > 0) {
                    int diff = rootHeight - rect.height();
                    boolean open = diff > rootHeight * 0.15;
                    int targetPad = (open && dialogOpen) ? diff : 0;
                    if (rootContainer.getPaddingBottom() != targetPad) {
                        rootContainer.setPadding(0, 0, 0, targetPad);
                    }
                    dispatchKeyboardState(open, dialogOpen ? 0 : (open ? diff : 0));
                }
            };
            rootContainer.getViewTreeObserver().addOnGlobalLayoutListener(keyboardLayoutListener);
        }
        rootContainer.addView(
            webView,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
        setContentView(rootContainer);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = Api33Back.register(this, this::handleBackNavigation);
        }
        webView.loadUrl(APP_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (pendingBackgroundRequestId != null) {
            outState.putString("pendingBackgroundRequestId", pendingBackgroundRequestId);
        }
        if (pendingWidgetBgRequestId != null) {
            outState.putString("pendingWidgetBgRequestId", pendingWidgetBgRequestId);
        }
        if (pendingIcsFilePath != null) {
            outState.putString("pendingIcsFilePath", pendingIcsFilePath);
        }
        if (pendingBackupFilePath != null) {
            outState.putString("pendingBackupFilePath", pendingBackupFilePath);
        }
        if (pendingBackupExportRequestId != null) {
            outState.putString("pendingBackupExportRequestId", pendingBackupExportRequestId);
        }
        if (pendingBackupImportRequestId != null) {
            outState.putString("pendingBackupImportRequestId", pendingBackupImportRequestId);
        }
    }

    private void registerNotificationPermission() {
        if (destroyed || isFinishing() || isDestroyed()) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
            == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return;
        }
        try {
            requestPermissions(
                new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
                3102
            );
        } catch (Exception ignored) {}
    }

    private void configureWindow() {
        applySystemBars(isSystemDark());
        requestHighRefreshRate();
    }

    private void requestHighRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? getDisplay()
                : getWindowManager().getDefaultDisplay();
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode best = current;
            for (Display.Mode mode : display.getSupportedModes()) {
                if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                    && mode.getPhysicalHeight() == current.getPhysicalHeight()
                    && mode.getRefreshRate() > best.getRefreshRate()) {
                    best = mode;
                }
            }
            WindowManager.LayoutParams params = getWindow().getAttributes();
            params.preferredRefreshRate = best.getRefreshRate();
            if (best.getModeId() != current.getModeId()) {
                params.preferredDisplayModeId = best.getModeId();
            }
            getWindow().setAttributes(params);
        } catch (Exception ignored) {}
    }

    private int lastKeyboardHeightPx = -1;

    private void dispatchKeyboardState(boolean open, int bottomPx) {
        final float density = Math.max(1f, getResources().getDisplayMetrics().density);
        final int cssBottomPx = open
            ? Math.round(Math.max(0, bottomPx) / density)
            : 0;
        if (open == lastKeyboardOpen && cssBottomPx == lastKeyboardHeightPx) return;
        lastKeyboardOpen = open;
        lastKeyboardHeightPx = cssBottomPx;
        WebView view = webView;
        if (destroyed || view == null || !isTrustedPage()) return;
        String js =
            "document.documentElement.style.setProperty('--ime-bottom','"
                + cssBottomPx
                + "px');document.body.classList.toggle('is-keyboard-open',"
                + open
                + ");window.dispatchEvent(new CustomEvent('gdut-keyboard-change',{detail:{open:"
                + open
                + ",bottomPx:"
                + cssBottomPx
                + "}}));";
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            view.evaluateJavascript(js, null);
        } else {
            view.post(
                () -> {
                    if (destroyed || webView == null || !isTrustedPage()) return;
                    webView.evaluateJavascript(js, null);
                }
            );
        }
    }

    private void dispatchKeyboardState(boolean open) {
        dispatchKeyboardState(open, 0);
    }

    private boolean isSystemDark() {
        int mode = getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private int appSurfaceColor(boolean dark) {
        if (customBackgroundActive) return Color.parseColor("#101318");
        return Color.parseColor(dark ? "#101318" : "#F5F7FB");
    }

    private int dialogKeyboardSurfaceColor(boolean dark) {
        return Color.parseColor(dark ? "#101318" : "#F8FAFD");
    }

    private void applySystemBars(boolean dark) {
        boolean lightIcons = dark || customBackgroundActive;
        int surfaceColor = appSurfaceColor(dark);
        int rootBg = dialogOpen ? dialogKeyboardSurfaceColor(dark) : surfaceColor;
        getWindow().setStatusBarColor(surfaceColor);
        getWindow().setNavigationBarColor(surfaceColor);
        getWindow().getDecorView().setBackgroundColor(surfaceColor);
        if (rootContainer != null) {
            rootContainer.setBackgroundColor(rootBg);
        }
        if (webView != null) {
            webView.setBackgroundColor(surfaceColor);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) return;
            int mask =
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            controller.setSystemBarsAppearance(lightIcons ? 0 : mask, mask);
            return;
        }

        int flags = lightIcons ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !lightIcons) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    private void configureWebView() {
        webView = new WebView(this);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        WebView.setWebContentsDebuggingEnabled(false);

        webView.addJavascriptInterface(new ScheduleBridge(), "GDUTSchedule");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(
            new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(
                    WebView view,
                    WebResourceRequest request
                ) {
                    Uri uri = request == null ? null : request.getUrl();
                    if (uri == null) return true;
                    if (isTrustedAppUrl(uri.toString())) return false;
                    if (request.isForMainFrame()) {
                        openExternal(uri);
                    }
                    return true;
                }

                @Override
                public void onPageStarted(
                    WebView view,
                    String url,
                    android.graphics.Bitmap favicon
                ) {
                    super.onPageStarted(view, url, favicon);
                    pageTrusted = isTrustedAppUrl(url);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    pageTrusted = isTrustedAppUrl(url);
                    if (pageTrusted) {
                        pageFinishedOnce = true;
                        openRequestedCourse();
                        flushDeferredEvent();
                        view.postDelayed(
                            MainActivity.this::registerNotificationPermission,
                            900L
                        );
                    }
                }

                @Override
                public boolean onRenderProcessGone(
                    WebView view,
                    RenderProcessGoneDetail detail
                ) {
                    if (destroyed) return true;
                    runOnUiThread(
                        () -> {
                            if (destroyed) return;
                            pageTrusted = false;
                            pageFinishedOnce = false;
                            try {
                                if (webView != null) {
                                    ViewGroup parent = (ViewGroup) webView.getParent();
                                    if (parent != null) parent.removeView(webView);
                                    webView.destroy();
                                    webView = null;
                                }
                            } catch (Exception ignored) {}
                            configureWebView();
                            if (rootContainer != null) {
                                rootContainer.removeAllViews();
                                rootContainer.addView(
                                    webView,
                                    new FrameLayout.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT
                                    )
                                );
                            } else {
                                setContentView(webView);
                            }
                            webView.loadUrl(APP_URL);
                        }
                    );
                    return true;
                }
            }
        );
        webView.setBackgroundColor(appSurfaceColor(isSystemDark()));
    }

    private void openExternal(Uri uri) {
        if (uri == null) return;
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
            return;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            // Keep the user inside the app if Android has no external handler.
        }
    }

    private volatile boolean dialogOpen = false;

    // Use an isolated school-only reader. It has no native JS interface or visible window.
    private final java.util.Map<String, AcademicReader> academicReaders = new java.util.HashMap<>();

    private final class AcademicReader extends WebViewClient implements Runnable {
        private final String kind, requestId;
        private final android.os.Handler timer = new android.os.Handler(android.os.Looper.getMainLooper());
        private WebView reader;

        AcademicReader(String kind, String requestId) { this.kind = kind; this.requestId = requestId; }

        String pauseMessage() {
            String warning=SchoolGuard.warning(MainActivity.this,"cet".equals(kind)?SchoolGuard.CET:SchoolGuard.PLAN);
            return warning==null && "plan".equals(kind)?SchoolGuard.warning(MainActivity.this,SchoolGuard.COURSES):warning;
        }

        @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, android.webkit.WebResourceRequest request) {
            return SchoolWebPolicy.intercept(MainActivity.this,request);
        }
        @Override public void onReceivedHttpError(WebView view, android.webkit.WebResourceRequest req,
                                                  android.webkit.WebResourceResponse res) {
            SchoolWebPolicy.record(MainActivity.this,req,res,"cet".equals(kind)?SchoolGuard.CET:SchoolGuard.PLAN);
            String warning=pauseMessage();
            if(warning!=null)timer.post(()->finish(null,warning));
        }

        void start() {
            try {
                String warning=pauseMessage();
                if(warning!=null){finish(null,warning);return;}
                reader = new WebView(MainActivity.this);
                reader.getSettings().setAllowFileAccess(false);
                reader.getSettings().setAllowContentAccess(false);
                reader.getSettings().setJavaScriptEnabled(true);
                reader.getSettings().setDomStorageEnabled(true);
                reader.getSettings().setSupportMultipleWindows(true);
                reader.setWebViewClient(this);
                reader.layout(0, 0, 1280, 900);
                timer.postDelayed(() -> finish(null, "教务查询超时，请稍后重试"), 25000);
                reader.loadUrl(BASE_URL + ("cet".equals(kind) ? "/xskjcjxx!kjcjList.action" : "/xsjxjhxx!xsjxjhList.action"));
            } catch (RuntimeException e) {
                finish(null, "无法启动查询，请重试");
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url != null && url.startsWith(BASE_URL + "/")) return false;
            timer.post(() -> finish(null, "请在应用内重新登录教务后再查询"));
            return true;
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (reader == null) return;
            if (url == null || !url.startsWith(BASE_URL + "/")) {
                finish(null, "请在应用内重新登录教务后再查询");
                return;
            }
            timer.removeCallbacks(this);
            timer.postDelayed(this, 400);
        }

        @Override public void run() {
            if (reader == null || destroyed) return;
            String pause=pauseMessage();
            if(pause!=null){finish(null,pause);return;}
            if (reader.getUrl() == null || !reader.getUrl().startsWith(BASE_URL + "/")) {
                finish(null, "请在应用内重新登录教务后再查询");
                return;
            }
            boolean cet = "cet".equals(kind);
            String script = "(kind=>{\nconst origin=\"https://jxfw.gdut.edu.cn\";\nif(location.origin!==origin)return;\nconst classify=t=>{\n t=t.replace(/\\s/g,\"\");\n const i=t.search(/多次访问不存在页面|禁止访问系统|访问过于频繁|访问频率过高/);\n if(i>=0)return \"paused:\"+t.slice(i,i+140);\n return /404[-:：]?notfound|页面不存在|页面未找到/i.test(t)?\"missingPage\":\"\";\n};\nconst notice=d=>{\n if(!d)return \"\";\n const w=d.defaultView;\n if(w?.__gdutWarning)return w.__gdutWarning;\n // Some grids leave the visible page unchanged when an HTTP 200 error body comes back.\n if(w?.jQuery?.fn?.on && !w.__gdutWatching){\n   w.__gdutWatching=true;\n   w.jQuery(d).on(\"ajaxComplete.gdut\",(_,xhr)=>{\n     try {\n       const text=(xhr.responseText||\"\").trim();\n       if(xhr.status!==200||!text||/^[\\[{]/.test(text))return;\n       const issue=classify(text.replace(/<[^>]{0,256}>/g,\" \"));\n       if(issue)w.__gdutWarning=issue;\n     }catch{}\n   });\n }\n return classify(d.body?.innerText||\"\")||(/\\b404\\b/.test(d.title||\"\")?\"missingPage\":\"\");\n};\nconst blocked=notice(document);\nif(blocked)return blocked;\nif(document.querySelector(\"input[type=password]\"))return \"login\";\nconst cet=kind===\"cet\";\nif(location.pathname!==(cet?\"/xskjcjxx!kjcjList.action\":\"/xsjxjhxx!xsjxjhList.action\"))return;\nconst state=globalThis.__gdutRead||(globalThis.__gdutRead={rows:[],plans:[],index:0,page:1});\nconst frame=state.frame;\nconst w=frame?frame.contentWindow:window;\nif(frame&&notice(w.document))return notice(w.document);\nif(frame&&w.location.pathname!==\"/xsjxjhxx!jxjhKc.action\")return;\nconst doc=w.document;\nconst field=c=>c.getAttribute(\"field\")||c.getAttribute(\"data-field\")||(c.getAttribute(\"aria-describedby\")||\"\").split(\"_\").pop();\nconst required=cet?\"kjkcmc\":frame?\"kcmc\":\"jhlxmc\";\nconst clean=v=>String(v??\"\").trim().replace(/^--$/,\"\");\nlet data=[],page=1,pages=1,expected,advance,ready=false;\nfor(const t of doc.querySelectorAll(\"table\")){\n if(t.grid&&t.p&&t.p.colModel.some(c=>c.name===required)){\n   if(t.grid.hDiv?.loading||!t.p.lastpage&&t.p.records!==0)return;\n   page=Number(t.p.page);pages=Number(t.p.lastpage);expected=t.p.records;\n   advance=n=>w.jQuery(t).trigger(\"reloadGrid\",[{page:n}]);\n   ready=!!t.p.lastpage||!!t.p._index;\n   break;\n }\n if(w.jQuery?.data(t,\"datagrid\")){\n   const grid=w.jQuery(t),opts=grid.datagrid(\"options\");\n   if(![...opts.columns,...(opts.frozenColumns||[])].flat().some(c=>c.field===required))continue;\n   const result=grid.datagrid(\"getData\");\n   if(!result?.rows)return;\n   data=result.rows;expected=result.total;page=Number(opts.pageNumber||1);pages=opts.pagination?Math.ceil(result.total/opts.pageSize):1;\n   advance=n=>grid.datagrid(\"gotoPage\",n);\n   ready=data.length>0||!!doc.querySelector(\".pagination-info\")?.textContent.match(/共\\s*0\\s*条/);\n   break;\n }\n}\nif(!data.length){\n for(const tr of doc.querySelectorAll(\"tr\")){\n   if(tr.closest?.(\"thead,tfoot,.datagrid-header,.ui-jqgrid-htable\"))continue;\n   const cells=Array.from(tr.cells||[]);\n   if(!cells.some(c=>c.tagName===\"TD\"&&field(c)===required))continue;\n   const row={};\n   for(const c of cells)if(field(c))row[field(c)]=clean(c.textContent);\n   if(!row.jxjhdm&&tr.classList.contains(\"jqgrow\"))row.jxjhdm=tr.id;\n   if(row[required])data.push(row);\n }\n}\n// EasyUI can expose its original TD header before the data grid is ready.\ndata=data.filter(r=>{\n const name=clean(r?.[required]).replace(/\\s/g,\"\");\n if(cet)return name && !/^(考级课程|考级课程名称|课程名称|考试名称)$/.test(name);\n return name && !(frame?/^(课程名(称)?|合计|小计|总计)$/:/^(教学)?计划类型$/).test(name);\n});\nif(!data.length&&!(ready&&cet&&/共\\s*0\\s*条|没有记录|暂无数据/.test(doc.body.innerText)))return;\nif(page!==state.page)return;\nconst sig=JSON.stringify(data);\nif(state.last===sig)return;\n// Count raw grid records before filtering out non-CET exams or unrelated plans.\n{\n if(cet && !data.length && pages===0 && Number(expected)===0)pages=1;\n if(!Number.isInteger(pages)||pages<page)return \"incomplete\";\n const total=expected==null||expected===\"\"?null:Number(expected);\n if(total!==null&&(!Number.isSafeInteger(total)||total<0))return \"incomplete\";\n if(page===1)state.coverage={pages,total,count:0,seen:new Set()};\n const check=state.coverage;\n if(!check||pages!==check.pages||total!==check.total)return \"incomplete\";\n if(cet||frame){\n   const keys=data.map(r=>JSON.stringify(Object.keys(r).sort().map(k=>[k,clean(r[k])])));\n   if(keys.some(k=>check.seen.has(k)))return \"incomplete\";\n   for(const k of keys)check.seen.add(k);\n }\n check.count+=data.length;\n if(total!==null&&(page===pages?check.count!==total:check.count>=total))return \"incomplete\";\n}\nstate.last=sig;\nfor(const r of data){\n if(!state.student&&/^\\d{7,16}$/.test(clean(r.xh)))state.student=clean(r.xh);\n if(cet){\n   if(/英语[四六]级|CET[- ]?[46]/i.test(r.kjkcmc))state.rows.push([\"kjkcmc\",\"kssj\",\"zcj\",\"xm1cj\",\"xm2cj\",\"xm3cj\",\"xm4cj\",\"xm5cj\",\"xnxqmc\"].map(k=>clean(r[k])));\n }else if(!frame){\n   const type=clean(r.jhlxmc),title=clean(r.sydx),id=clean(r.jxjhdm);\n   if(/公选/.test(type+title)||!/培养方案|主修|辅修|双学位|第二专业|微专业/.test(type))continue;\n   if(!id)return \"missingPlan\";\n   if(!state.plans.some(p=>p.id===id))state.plans.push({type,title,id});\n }else{\n   const p=state.plans[state.index];\n   state.rows.push([p.type,p.title,...[\"kcbh\",\"kcmc\",\"xf\",\"xdfsmc\",\"kkxqmc1\",\"kcflmc\",\"jhfxmc\"].map(k=>clean(r[k])),p.id]);\n }\n}\nif(page<pages){\n if(page>=32||!advance)return \"incomplete\";\n state.page++;advance(state.page);return;\n}\nif(!cet){\n if(!state.plans.length)return \"missingPlan\";\n if(frame){frame.remove();state.index++}\n const plan=state.plans[state.index];\n if(plan){\n   state.page=1;state.last=\"\";\n   const f=state.frame=document.createElement(\"iframe\");\n   f.width=1200;f.height=800;\n   f.src=origin+\"/xsjxjhxx!jxjhKc.action?jxjhdm=\"+encodeURIComponent(plan.id);\n   document.body.appendChild(f);return;\n }\n}\nconst cols=cet?[\"考级课程\",\"考试时间\",\"总成绩\",\"听力成绩\",\"阅读成绩\",\"写作成绩\",\"综合成绩\",\"口语成绩\",\"学年学期\"]:[\"计划类型\",\"培养计划\",\"课程编号\",\"课程名称\",\"学分\",\"课程性质\",\"开课学期\",\"课程分类\",\"模块方向\",\"计划编号\"];\nconst s=JSON.stringify({cols,rows:state.rows,student:state.student,confirmed:true});\nreturn s.length<450000?s:\"incomplete\";\n})" + (cet ? "('cet')" : "('plan')");
            reader.evaluateJavascript(script, value -> {
                if (reader == null) return;
                try {
                    Object result = new org.json.JSONTokener(value).nextValue();
                    if (result instanceof String && result.toString().startsWith("paused:")) {
                        SchoolGuard.report(MainActivity.this,BASE_URL+"/",200,result.toString(),null);
                        finish(null,pauseMessage());
                        return;
                    }
                    if ("missingPage".equals(result)) {
                        SchoolGuard.report(MainActivity.this,"cet".equals(kind)?SchoolGuard.CET:SchoolGuard.PLAN,404,null,null);
                        finish(null,pauseMessage());
                        return;
                    }
                    if ("missingPlan".equals(result)) {
                        finish(null, "未找到可读取的专业培养方案");
                        return;
                    }
                    if ("incomplete".equals(result)) {
                        finish(null, "教务未返回完整列表，已保留原记录");
                        return;
                    }
                    if ("login".equals(result)) {
                        finish(null, "登录已过期，请在应用内重新登录教务");
                        return;
                    }
                    if (result instanceof String && ((String)result).startsWith("{")) {
                        JSONObject table = new JSONObject((String)result);
                        String student = table.optString("student", "");
                        table.remove("student");
                        if (student.matches("[0-9]{7,16}")) {
                            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                                .digest(("gdut-academic:" + student).getBytes("UTF-8"));
                            table.put("owner", android.util.Base64.encodeToString(digest, android.util.Base64.NO_WRAP));
                        }
                        finish(table.toString(), null);
                        return;
                    }
                } catch (Exception ignored) {}
                timer.removeCallbacks(this);
                timer.postDelayed(this, 600);
            });
        }

        void finish(String rows, String error) {
            if (academicReaders.get(kind) != this) return;
            dispose();
            if (!destroyed && isTrustedPage())
                postEvent("gdut-academic", requestId, rows != null, rows, error);
        }

        void dispose() {
            timer.removeCallbacksAndMessages(null);
            if (academicReaders.get(kind) == this) academicReaders.remove(kind);
            WebView old = reader;
            reader = null;
            if (old != null) {
                old.setWebViewClient(null);
                old.stopLoading();
                old.destroy();
            }
        }
    }

    private final class ScheduleBridge {
        private static final int NOTES_REVISION = 4;

        @JavascriptInterface
        public boolean shouldShowReleaseNotes() {
            try {
                android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                android.content.SharedPreferences prefs = getSharedPreferences("release_notes", MODE_PRIVATE);
                if (info.lastUpdateTime <= info.firstInstallTime) {
                    prefs.edit().putInt("seen", info.versionCode).putInt("revision", NOTES_REVISION).apply();
                    return false;
                }
                int seen = prefs.getInt("seen", 0);
                return seen < info.versionCode || (seen == info.versionCode && prefs.getInt("revision", 0) < NOTES_REVISION);
            } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void markReleaseNotesSeen() {
            try {
                int version = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                getSharedPreferences("release_notes", MODE_PRIVATE).edit().putInt("seen", version).putInt("revision", NOTES_REVISION).apply();
            } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
                // The package may have been removed during an update.
            }
        }

        @JavascriptInterface
        public void setDialogOpen(boolean open) {
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (!isTrustedPage()) return;
                    dialogOpen = open;
                    if (rootContainer != null) {
                        boolean dark = userDarkTheme != null ? userDarkTheme : isSystemDark();
                        rootContainer.setBackgroundColor(
                            dialogOpen ? dialogKeyboardSurfaceColor(dark) : appSurfaceColor(dark)
                        );
                        rootContainer.requestApplyInsets();
                    }
                }
            );
        }

        @JavascriptInterface
        public void setSystemTheme(boolean dark) {
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (isTrustedPage()) {
                        userDarkTheme = dark;
                        applySystemBars(dark);
                    }
                }
            );
        }

        @JavascriptInterface
        public void setCustomBackgroundActive(boolean active) {
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (!isTrustedPage()) return;
                    customBackgroundActive = active;
                    applySystemBars(userDarkTheme != null ? userDarkTheme : isSystemDark());
                }
            );
        }

        @JavascriptInterface
        public void pickBackgroundMedia(String requestId) {
            if (requestId == null || !requestId.matches("background-\\d{12,16}")) {
                return;
            }
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (!isTrustedPage()) {
                        dispatchBackgroundMediaError(
                            requestId,
                            "页面来源校验失败，请重新打开 App"
                        );
                        return;
                    }
                    try {
                        pendingBackgroundRequestId = requestId;
                        if (Build.VERSION.SDK_INT >= 33) {
                            try {
                                Intent photoPicker = new Intent(
                                    android.provider.MediaStore.ACTION_PICK_IMAGES
                                );
                                startActivityForResult(photoPicker, BACKGROUND_REQUEST);
                                return;
                            } catch (Exception ignored) {
                                // Fall back to document picker if Photo Picker is unavailable.
                            }
                        }
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("*/*");
                        intent.putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            new String[] { "image/*", "video/*" }
                        );
                        startActivityForResult(intent, BACKGROUND_REQUEST);
                    } catch (Exception error) {
                        pendingBackgroundRequestId = null;
                        dispatchBackgroundMediaError(
                            requestId,
                            error.getMessage() == null
                                ? "无法打开文件选择器"
                                : error.getMessage()
                        );
                    }
                }
            );
        }

        @JavascriptInterface
        public void pickWidgetBackgroundImage(String requestId) {
            if (requestId == null || !requestId.matches("widgetbg-\\d{12,16}")) {
                return;
            }
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (!isTrustedPage()) {
                        dispatchWidgetBackgroundEvent(requestId, false, "页面来源校验失败");
                        return;
                    }
                    try {
                        pendingWidgetBgRequestId = requestId;
                        if (Build.VERSION.SDK_INT >= 33) {
                            try {
                                Intent photoPicker = new Intent(
                                    android.provider.MediaStore.ACTION_PICK_IMAGES
                                );
                                photoPicker.setType("image/*");
                                startActivityForResult(photoPicker, WIDGET_BG_REQUEST);
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("image/*");
                        startActivityForResult(intent, WIDGET_BG_REQUEST);
                    } catch (Exception error) {
                        pendingWidgetBgRequestId = null;
                        dispatchWidgetBackgroundEvent(
                            requestId,
                            false,
                            error.getMessage() == null ? "无法打开相册" : error.getMessage()
                        );
                    }
                }
            );
        }

        @JavascriptInterface
        public void clearWidgetBackgroundImage() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            synchronized (widgetFileLock) {
                                try {
                                    WidgetStyleHelper.widgetBgFile(appContext).delete();
                                    WidgetStyleHelper.widgetBgSourceFile(appContext).delete();
                                    WidgetStyleHelper.widgetBgDraftFile(appContext).delete();
                                    WidgetDataStore.setWidgetCrop(appContext, 100, 0, 0);
                                    WidgetDataStore.setWidgetBgEnabled(appContext, false);
                                } catch (Exception ignored) {
                                }
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void setWidgetAppearance(int bgOpacity, int scrimAlpha) {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> WidgetDataStore.setWidgetAppearance(appContext, bgOpacity, scrimAlpha)
                    );
                }
            );
        }

        @JavascriptInterface
        public String getWidgetAppearance() {
            if (destroyed || !pageTrusted) return "{}";
            return WidgetDataStore.getWidgetAppearanceJson(getApplicationContext());
        }

        @JavascriptInterface
        public String getWidgetBackgroundPreview() {
            if (destroyed || !pageTrusted) return "";
            Context appContext = getApplicationContext();
            synchronized (widgetFileLock) {
                java.io.File src = WidgetStyleHelper.widgetBgSourceFile(appContext);
                if (src.exists()) return readWidgetImageDataUrlLocked(src);
                return readWidgetImageDataUrlLocked(WidgetStyleHelper.widgetBgFile(appContext));
            }
        }

        @JavascriptInterface
        public void commitWidgetBackgroundDraft(
            int bgOpacity,
            int scrimAlpha,
            int scalePercent,
            int offsetX,
            int offsetY
        ) {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            synchronized (widgetFileLock) {
                                try {
                                    java.io.File draft = WidgetStyleHelper.widgetBgDraftFile(appContext);
                                    java.io.File source = WidgetStyleHelper.widgetBgSourceFile(appContext);
                                    java.io.File target = WidgetStyleHelper.widgetBgFile(appContext);
                                    if (draft.exists()) {
                                        copyFile(draft, source);
                                        draft.delete();
                                    }
                                    if (source.exists()) {
                                        renderCroppedWidgetBackground(
                                            source,
                                            target,
                                            scalePercent,
                                            offsetX,
                                            offsetY
                                        );
                                    }
                                    WidgetDataStore.setWidgetCrop(appContext, scalePercent, offsetX, offsetY);
                                    WidgetDataStore.setWidgetAppearance(appContext, bgOpacity, scrimAlpha);
                                    if (target.exists()) {
                                        WidgetDataStore.setWidgetBgEnabled(appContext, true);
                                    }
                                } catch (Exception ignored) {
                                }
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void discardWidgetBackgroundDraft() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            synchronized (widgetFileLock) {
                                try {
                                    WidgetStyleHelper.widgetBgDraftFile(appContext).delete();
                                } catch (Exception ignored) {
                                }
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void clearBackgroundMedia() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    submitTask(executor, () -> deleteBackgroundFiles(null));
                }
            );
        }

        @JavascriptInterface
        public void clearSessionCookies() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    try {
                        CookieManager manager = CookieManager.getInstance();
                        manager.removeAllCookies(null);
                        manager.flush();
                    } catch (Exception ignored) {
                    }
                }
            );
        }

        @JavascriptInterface
        public void clearLocalNativeData() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    try {
                        CookieManager manager = CookieManager.getInstance();
                        manager.removeAllCookies(null);
                        manager.flush();
                    } catch (Exception ignored) {
                    }
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            deleteBackgroundFiles(null);
                            synchronized (widgetFileLock) {
                                WidgetStyleHelper.widgetBgFile(appContext).delete();
                                WidgetStyleHelper.widgetBgDraftFile(appContext).delete();
                                WidgetStyleHelper.widgetBgSourceFile(appContext).delete();
                            }
                            WidgetDataStore.clearAll(appContext);
                        }
                    );
                    submitSchedulerTask(
                        () -> {
                            FocusScheduler.replaceEvents(appContext, "[]");
                            FocusNotificationDispatcher.cancel(
                                appContext,
                                CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
                            );
                            CalendarSyncHelper.clearSyncedEvents(appContext);
                            AutoDndHelper.clearAll(appContext);
                            WearableRelayHelper.clearAll(appContext);
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public boolean exportIcsFile(String filename, String content) {
            if (content == null || content.isEmpty() || content.length() > 2_000_000) {
                return false;
            }
            WebView view = webView;
            if (destroyed || view == null || !pageTrusted) return false;
            String safeName =
                filename == null || filename.trim().isEmpty()
                    ? "gdut-schedule.ics"
                    : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    try {
                        File tempIcs = new File(
                            getCacheDir(),
                            "pending-export-" + System.currentTimeMillis() + ".ics"
                        );
                        try (FileOutputStream fos = new FileOutputStream(tempIcs)) {
                            fos.write(content.getBytes(StandardCharsets.UTF_8));
                            fos.flush();
                        }
                        pendingIcsFilePath = tempIcs.getAbsolutePath();
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("text/calendar");
                        intent.putExtra(Intent.EXTRA_TITLE, safeName);
                        startActivityForResult(intent, EXPORT_ICS_REQUEST);
                    } catch (Exception ignored) {
                        pendingIcsFilePath = null;
                    }
                }
            );
            return true;
        }

        @JavascriptInterface
        public void syncFocusEvents(String eventsJson) {
            if (eventsJson == null || eventsJson.length() > 500000) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitSchedulerTask(
                        () -> FocusScheduler.replaceEvents(appContext, eventsJson)
                    );
                }
            );
        }

        @JavascriptInterface
        public void requestCalendarSyncStatus(String requestId) {
            if (requestId == null || !requestId.matches("cal-\\d{12,18}(?:-\\d{1,6})?")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    dispatchCalendarSyncStatus(requestId);
                }
            );
        }

        @JavascriptInterface
        public void syncToSystemCalendar(String payloadJson, String requestId) {
            if (requestId == null || !requestId.matches("cal-\\d{12,18}(?:-\\d{1,6})?")) return;
            if (payloadJson == null || payloadJson.length() > 1_000_000) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    if (!CalendarSyncHelper.hasPermissions(MainActivity.this)) {
                        pendingCalendarAction = "sync";
                        pendingCalendarPayload = payloadJson;
                        pendingCalendarRequestId = requestId;
                        requestPermissions(
                            new String[] {
                                android.Manifest.permission.READ_CALENDAR,
                                android.Manifest.permission.WRITE_CALENDAR,
                            },
                            CALENDAR_PERMISSION_REQUEST
                        );
                        return;
                    }
                    runCalendarSyncTask(payloadJson, requestId);
                }
            );
        }

        @JavascriptInterface
        public void syncToSystemCalendarAuto(String payloadJson) {
            if (payloadJson == null || payloadJson.length() > 1_000_000) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    if (!CalendarSyncHelper.isAutoSyncEnabled(appContext)
                        || !CalendarSyncHelper.hasPermissions(appContext)) {
                        return;
                    }
                    submitSchedulerTask(
                        () -> {
                            JSONObject detail = CalendarSyncHelper.syncEvents(
                                appContext,
                                payloadJson,
                                true
                            );
                            if (detail != null && !detail.optBoolean("skipped", false)) {
                                postCalendarSyncEvent(detail);
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void clearSystemCalendar(String requestId) {
            if (requestId == null || !requestId.matches("cal-\\d{12,18}(?:-\\d{1,6})?")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    if (!CalendarSyncHelper.hasPermissions(MainActivity.this)) {
                        pendingCalendarAction = "clear";
                        pendingCalendarPayload = null;
                        pendingCalendarRequestId = requestId;
                        requestPermissions(
                            new String[] {
                                android.Manifest.permission.READ_CALENDAR,
                                android.Manifest.permission.WRITE_CALENDAR,
                            },
                            CALENDAR_PERMISSION_REQUEST
                        );
                        return;
                    }
                    runCalendarClearTask(requestId);
                }
            );
        }

        @JavascriptInterface
        public void checkAppUpdate(String requestId) {
            if (requestId == null || !requestId.matches("upd-\\d{12,18}(?:-\\d{1,6})?")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            JSONObject result = AppUpdateHelper.checkForUpdate(
                                appContext,
                                probe -> {
                                    try {
                                        JSONObject ev = new JSONObject(probe.toString());
                                        ev.put("requestId", requestId);
                                        ev.put("action", "probe");
                                        dispatchCustomEvent("gdut-app-update", ev);
                                    } catch (Exception ignored) {}
                                }
                            );
                            try {
                                result.put("requestId", requestId);
                                result.put("action", "check");
                            } catch (Exception ignored) {}
                            dispatchCustomEvent("gdut-app-update", result);
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void downloadAppUpdate(String requestId, String urlsJson, String expectedSha256) {
            if (requestId == null || !requestId.matches("upd-\\d{12,18}(?:-\\d{1,6})?")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    java.util.List<String> urls = new java.util.ArrayList<>();
                    try {
                        JSONArray arr = new JSONArray(urlsJson == null ? "[]" : urlsJson);
                        for (int i = 0; i < arr.length(); i++) {
                            String u = arr.optString(i, "").trim();
                            if (u.startsWith("https://")) urls.add(u);
                        }
                    } catch (Exception ignored) {}
                    java.util.concurrent.atomic.AtomicBoolean prev = activeUpdateCancel;
                    if (prev != null) prev.set(true);
                    java.util.concurrent.atomic.AtomicBoolean cancelFlag =
                        new java.util.concurrent.atomic.AtomicBoolean(false);
                    activeUpdateCancel = cancelFlag;
                    updateDownloading = true;
                    Context appContext = getApplicationContext();
                    AppUpdateHelper.showDownloadNotification(appContext, 0, "正在连接下载通道…");
                    final long[] lastNotifMs = new long[] { 0L };
                    submitTask(
                        AppUpdateHelper.DOWNLOAD_EXECUTOR,
                        () -> {
                            JSONObject res;
                            try {
                                res = AppUpdateHelper.downloadAndVerifyApk(
                                    appContext,
                                    urls,
                                    expectedSha256,
                                    cancelFlag,
                                    (percent, downloaded, total, statusText) -> {
                                        long now = System.currentTimeMillis();
                                        if (now - lastNotifMs[0] >= 420L || percent >= 100) {
                                            lastNotifMs[0] = now;
                                            AppUpdateHelper.showDownloadNotification(
                                                appContext,
                                                percent,
                                                statusText
                                            );
                                        }
                                        JSONObject prog = new JSONObject();
                                        try {
                                            prog.put("requestId", requestId);
                                            prog.put("action", "progress");
                                            prog.put("percent", percent);
                                            prog.put("downloadedBytes", downloaded);
                                            prog.put("totalBytes", total);
                                            prog.put("statusText", statusText);
                                        } catch (Exception ignored) {}
                                        dispatchCustomEvent("gdut-app-update", prog);
                                    }
                                );
                            } finally {
                                if (activeUpdateCancel == cancelFlag) {
                                    updateDownloading = false;
                                }
                            }
                            if (res.optBoolean("ok", false)) {
                                if (!destroyed && activityResumed) {
                                    AppUpdateHelper.cancelDownloadNotification(appContext);
                                    runOnUiThread(
                                        () -> {
                                            String installState = AppUpdateHelper.launchInstaller(MainActivity.this);
                                            if ("need_install_permission".equals(installState)) {
                                                pendingInstallAfterPermission = true;
                                            }
                                            try {
                                                res.put("requestId", requestId);
                                                res.put("action", "download");
                                                res.put("installState", installState);
                                            } catch (Exception ignored) {}
                                            dispatchCustomEvent("gdut-app-update", res);
                                        }
                                    );
                                } else {
                                    AppUpdateHelper.showReadyToInstallNotification(appContext);
                                    try {
                                        res.put("requestId", requestId);
                                        res.put("action", "download");
                                        res.put("installState", "ready_background");
                                    } catch (Exception ignored) {}
                                    dispatchCustomEvent("gdut-app-update", res);
                                }
                            } else {
                                AppUpdateHelper.cancelDownloadNotification(appContext);
                                try {
                                    res.put("requestId", requestId);
                                    res.put("action", "download");
                                } catch (Exception ignored) {}
                                dispatchCustomEvent("gdut-app-update", res);
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void cancelAppUpdateDownload() {
            java.util.concurrent.atomic.AtomicBoolean flag = activeUpdateCancel;
            if (flag != null) flag.set(true);
            updateDownloading = false;
            AppUpdateHelper.cancelDownloadNotification(getApplicationContext());
        }

        @JavascriptInterface
        public boolean installPendingAppUpdate() {
            if (destroyed || !pageTrusted) return false;
            runOnUiThread(
                () -> {
                    if (destroyed) return;
                    String installState = AppUpdateHelper.launchInstaller(MainActivity.this);
                    if ("need_install_permission".equals(installState)) {
                        pendingInstallAfterPermission = true;
                    }
                    JSONObject detail = new JSONObject();
                    try {
                        detail.put("action", "install");
                        detail.put("ok", "launched".equals(installState));
                        detail.put("installState", installState);
                    } catch (Exception ignored) {}
                    dispatchCustomEvent("gdut-app-update", detail);
                }
            );
            return true;
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (url == null || !url.startsWith("https://")) return false;
            if (destroyed || !pageTrusted) return false;
            runOnUiThread(
                () -> {
                    if (destroyed) return;
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception ignored) {}
                }
            );
            return true;
        }

        @JavascriptInterface
        public void requestFocusStatus(String requestId) {
            if (requestId == null || !requestId.matches("focus-\\d{12,18}(?:-\\d{1,6})?")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    submitTask(
                        executor,
                        () -> {
                            String status = FocusScheduler.status(MainActivity.this, requestId);
                            if (view == null) return;
                            view.post(
                                () -> {
                                    if (webView == null || !isTrustedPage()) return;
                                    try {
                                        JSONObject detail = new JSONObject(status);
                                        detail.put(
                                            "testNotificationActive",
                                            FocusScheduler.isTestNotificationActive(MainActivity.this)
                                        );
                                        String script =
                                            "window.dispatchEvent(new CustomEvent('gdut-focus-status',{detail:JSON.parse("
                                                + JSONObject.quote(detail.toString())
                                                + ")}));";
                                        webView.evaluateJavascript(script, null);
                                    } catch (Exception ignored) {}
                                }
                            );
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public boolean showFocusTest() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.showTest(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean showExamFocusTest() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.showExamTest(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean showCourseDayFocusTest() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.showCourseDayTest(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean scheduleFocusTest() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.showTestDelayed(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void cancelFocusTest() {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitSchedulerTask(() -> FocusScheduler.cancelTest(appContext));
                }
            );
        }

        @JavascriptInterface
        public boolean pinTaskIsland(String eventJson) {
            if (destroyed || !pageTrusted) return false;
            try {
                if (eventJson == null || eventJson.trim().isEmpty() || eventJson.length() > 32_000) {
                    return false;
                }
                JSONObject event = new JSONObject(eventJson);
                Context appContext = getApplicationContext();
                boolean shown = FocusNotificationDispatcher.showTimedNotice(
                    appContext,
                    event,
                    CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
                );
                if (shown) {
                    WidgetDataStore.setPinnedTaskId(appContext, event.optString("taskId", ""));
                }
                return shown;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void unpinTaskIsland(String taskId) {
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitSchedulerTask(
                        () -> {
                            if (WidgetDataStore.clearPinnedTaskIfMatches(appContext, taskId)) {
                                FocusNotificationDispatcher.cancel(
                                    appContext,
                                    CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
                                );
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void syncWidgetData(String widgetJson) {
            if (widgetJson == null || widgetJson.length() > 500_000) return;
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitTask(
                        executor,
                        () -> {
                            try {
                                WidgetDataStore.saveWidgetData(appContext, widgetJson);
                            } catch (Exception ignored) {}
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public String consumeCompletedTaskIds() {
            if (destroyed || !pageTrusted) return "[]";
            try {
                return WidgetDataStore.consumeCompletedTaskIds(getApplicationContext());
            } catch (Exception ignored) {
                return "[]";
            }
        }

        @JavascriptInterface
        public boolean openFocusSettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.openSettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openPromotedNotificationSettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.openPromotedNotificationSettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean requestNotificationPermission() {
            if (destroyed || !pageTrusted) return false;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                        != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    if (shouldShowRequestPermissionRationale(
                            android.Manifest.permission.POST_NOTIFICATIONS
                        )) {
                        runOnUiThread(MainActivity.this::registerNotificationPermission);
                        return true;
                    }
                }
                return FocusScheduler.openSettings(getApplicationContext());
            } catch (Exception ignored) {
                return FocusScheduler.openSettings(getApplicationContext());
            }
        }

        @JavascriptInterface
        public boolean openBackgroundSettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.openBackgroundSettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String getAutomationStatus() {
            if (destroyed || !pageTrusted) return "{}";
            try {
                Context appContext = getApplicationContext();
                JSONObject out = new JSONObject();
                out.put("wearable", WearableRelayHelper.getConfig(appContext));
                out.put("dnd", AutoDndHelper.getStatus(appContext));
                return out.toString();
            } catch (Exception ignored) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean setWearableConfig(String configJson) {
            if (destroyed || !pageTrusted) return false;
            try {
                WearableRelayHelper.saveConfig(getApplicationContext(), configJson);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String sendWearableTest() {
            if (destroyed || !pageTrusted) return "error";
            try {
                return WearableRelayHelper.sendTest(getApplicationContext());
            } catch (Exception ignored) {
                return "error";
            }
        }

        @JavascriptInterface
        public String sendWearableDelayedTest() {
            if (destroyed || !pageTrusted) return "error";
            try {
                return WearableRelayHelper.sendTestDelayed(getApplicationContext(), 5000L);
            } catch (Exception ignored) {
                return "error";
            }
        }

        @JavascriptInterface
        public boolean setAutoDndConfig(String configJson) {
            if (destroyed || !pageTrusted) return false;
            try {
                Context appContext = getApplicationContext();
                submitSchedulerTask(() -> AutoDndHelper.saveConfig(appContext, configJson));
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void syncAutoDndWindows(String windowsJson) {
            if (windowsJson == null || windowsJson.length() > 200_000) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    Context appContext = getApplicationContext();
                    submitSchedulerTask(() -> AutoDndHelper.replaceWindows(appContext, windowsJson));
                }
            );
        }

        @JavascriptInterface
        public boolean openDndSettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return AutoDndHelper.openSettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean exportBackupFile(String filename, String content, String requestId) {
            if (requestId == null || !requestId.matches("backup-export-\\d{12,16}")) {
                return false;
            }
            if (content == null || content.isEmpty() || content.length() > 5_000_000) {
                postEvent("gdut-backup-export", requestId, false, null, "备份内容为空或超出 5MB 限制");
                return false;
            }
            WebView view = webView;
            if (destroyed || view == null || !pageTrusted) return false;
            String safeName =
                filename == null || filename.trim().isEmpty()
                    ? "gdut-schedule-backup.json"
                    : filename.replaceAll("[^a-zA-Z0-9._-]", "_");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                submitTask(
                    executor,
                    () -> {
                        if (exportBackupToDownloads(safeName, content, requestId)) {
                            return;
                        }
                        WebView wv = webView;
                        if (!destroyed && wv != null) {
                            wv.post(() -> launchBackupCreateDocument(safeName, content, requestId));
                        }
                    }
                );
                return true;
            }

            view.post(() -> launchBackupCreateDocument(safeName, content, requestId));
            return true;
        }

        private boolean exportBackupToDownloads(String safeName, String content, String requestId) {
            android.content.ContentResolver resolver = getContentResolver();
            Uri insertedUri = null;
            try {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/json");
                values.put(
                    android.provider.MediaStore.Downloads.RELATIVE_PATH,
                    android.os.Environment.DIRECTORY_DOWNLOADS
                );
                values.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);

                insertedUri = resolver.insert(
                    android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
                );
                if (insertedUri == null) return false;

                try (OutputStream out = resolver.openOutputStream(insertedUri, "wt")) {
                    if (out == null) throw new IllegalStateException("openOutputStream returned null");
                    out.write(content.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }

                android.content.ContentValues done = new android.content.ContentValues();
                done.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(insertedUri, done, null, null);

                String actualName = safeName;
                try (android.database.Cursor cursor = resolver.query(
                    insertedUri,
                    new String[] { android.provider.MediaStore.Downloads.DISPLAY_NAME },
                    null,
                    null,
                    null
                )) {
                    if (cursor != null && cursor.moveToFirst()) {
                        String queried = cursor.getString(0);
                        if (queried != null && !queried.trim().isEmpty()) {
                            actualName = queried.trim();
                        }
                    }
                } catch (Exception ignored) {}

                postEvent("gdut-backup-export", requestId, true, "已保存到手机 Download/" + actualName, null);
                return true;
            } catch (Exception ignored) {
                if (insertedUri != null) {
                    try {
                        resolver.delete(insertedUri, null, null);
                    } catch (Exception ignored2) {}
                }
                return false;
            }
        }

        private void launchBackupCreateDocument(String safeName, String content, String requestId) {
            if (destroyed || !isTrustedPage()) return;
            try {
                File tempBackup = new File(
                    getCacheDir(),
                    "pending-backup-" + System.currentTimeMillis() + ".json"
                );
                try (FileOutputStream fos = new FileOutputStream(tempBackup)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                    fos.flush();
                }
                pendingBackupFilePath = tempBackup.getAbsolutePath();
                pendingBackupExportRequestId = requestId;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, safeName);
                try {
                    startActivityForResult(intent, EXPORT_BACKUP_REQUEST);
                } catch (android.content.ActivityNotFoundException notFound) {
                    intent.setType("*/*");
                    startActivityForResult(intent, EXPORT_BACKUP_REQUEST);
                }
            } catch (Exception error) {
                if (pendingBackupFilePath != null) {
                    new File(pendingBackupFilePath).delete();
                }
                pendingBackupFilePath = null;
                pendingBackupExportRequestId = null;
                String msg = error.getMessage();
                postEvent(
                    "gdut-backup-export",
                    requestId,
                    false,
                    null,
                    msg == null || msg.isEmpty() ? "无法打开系统文件保存器" : "导出失败：" + msg
                );
            }
        }

        @JavascriptInterface
        public boolean writeClipboardText(String text) {
            if (destroyed || !pageTrusted) return false;
            if (text == null || text.isEmpty() || text.length() > 2_000_000) return false;
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                return writeClipboardTextOnMainThread(text);
            }
            final boolean[] holder = new boolean[] { false };
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(
                () -> {
                    try {
                        holder[0] = writeClipboardTextOnMainThread(text);
                    } finally {
                        latch.countDown();
                    }
                }
            );
            try {
                latch.await(350L, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            return holder[0];
        }

        private boolean writeClipboardTextOnMainThread(String text) {
            try {
                Context appContext = getApplicationContext();
                android.content.ClipboardManager clipboard =
                    (android.content.ClipboardManager) appContext.getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard == null) return false;
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("gdut-schedule", text));
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String readClipboardText() {
            if (destroyed || !pageTrusted) return "";
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                return readClipboardTextOnMainThread();
            }
            final String[] holder = new String[] { "" };
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(
                () -> {
                    try {
                        holder[0] = readClipboardTextOnMainThread();
                    } finally {
                        latch.countDown();
                    }
                }
            );
            try {
                latch.await(350L, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            return holder[0] == null ? "" : holder[0];
        }

        private String readClipboardTextOnMainThread() {
            try {
                Context appContext = getApplicationContext();
                android.content.ClipboardManager clipboard =
                    (android.content.ClipboardManager) appContext.getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard == null || !clipboard.hasPrimaryClip()) return "";
                android.content.ClipData clip = clipboard.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";
                CharSequence raw = clip.getItemAt(0).coerceToText(appContext);
                if (raw == null) return "";
                String text = raw.toString();
                return text.length() > 2_000_000 ? "" : text;
            } catch (Exception ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String listDownloadBackups() {
            if (destroyed || !pageTrusted) return "[]";
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return "[]";
            JSONArray list = new JSONArray();
            try {
                android.content.ContentResolver resolver = getContentResolver();
                String[] projection = new String[] {
                    android.provider.MediaStore.Downloads._ID,
                    android.provider.MediaStore.Downloads.DISPLAY_NAME,
                    android.provider.MediaStore.Downloads.SIZE,
                    android.provider.MediaStore.Downloads.DATE_MODIFIED,
                };
                try (android.database.Cursor cursor = resolver.query(
                    android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    projection,
                    android.provider.MediaStore.Downloads.DISPLAY_NAME + " LIKE ?",
                    new String[] { "gdut-schedule-backup%.json" },
                    android.provider.MediaStore.Downloads.DATE_MODIFIED + " DESC"
                )) {
                    if (cursor != null) {
                        while (cursor.moveToNext() && list.length() < 8) {
                            long id = cursor.getLong(0);
                            String name = cursor.getString(1);
                            long size = cursor.getLong(2);
                            long modSec = cursor.getLong(3);
                            Uri uri = android.content.ContentUris.withAppendedId(
                                android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                                id
                            );
                            JSONObject item = new JSONObject();
                            item.put("uri", uri.toString());
                            item.put("name", name == null ? "backup.json" : name);
                            item.put("size", size);
                            item.put("modifiedAt", modSec * 1000L);
                            list.put(item);
                        }
                    }
                }
            } catch (Exception ignored) {
                return "[]";
            }
            return list.toString();
        }

        @JavascriptInterface
        public boolean readDownloadBackup(String uriString, String requestId) {
            if (requestId == null || !requestId.matches("backup-\\d{12,16}")) return false;
            if (uriString == null || !uriString.startsWith("content://media/")) {
                postEvent("gdut-backup-import", requestId, false, null, "无效的备份文件路径");
                return false;
            }
            if (destroyed || webView == null || !pageTrusted) return false;
            submitTask(
                executor,
                () -> {
                    try {
                        Uri uri = Uri.parse(uriString);
                        try (InputStream in = getContentResolver().openInputStream(uri)) {
                            if (in == null) {
                                postEvent("gdut-backup-import", requestId, false, null, "无法读取该备份文件");
                                return;
                            }
                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            byte[] buf = new byte[8192];
                            int total = 0;
                            int n;
                            while ((n = in.read(buf)) != -1) {
                                total += n;
                                if (total > 5_000_000) {
                                    postEvent("gdut-backup-import", requestId, false, null, "备份文件超出 5MB 限制");
                                    return;
                                }
                                baos.write(buf, 0, n);
                            }
                            String text = baos.toString(StandardCharsets.UTF_8.name());
                            postEvent("gdut-backup-import", requestId, true, text, null);
                        }
                    } catch (Exception err) {
                        String msg = err.getMessage();
                        postEvent(
                            "gdut-backup-import",
                            requestId,
                            false,
                            null,
                            msg == null || msg.isEmpty() ? "读取备份文件失败" : msg
                        );
                    }
                }
            );
            return true;
        }

        @JavascriptInterface
        public boolean importBackupFile(String requestId) {
            if (requestId == null || !requestId.matches("backup-\\d{12,16}")) return false;
            WebView view = webView;
            if (destroyed || view == null || !pageTrusted) return false;
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    try {
                        pendingBackupImportRequestId = requestId;
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("*/*");
                        intent.putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            new String[] { "application/json", "text/plain" }
                        );
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            intent.putExtra(
                                android.provider.DocumentsContract.EXTRA_INITIAL_URI,
                                android.provider.DocumentsContract.buildDocumentUri(
                                    "com.android.externalstorage.documents",
                                    "primary:Download"
                                )
                            );
                        }
                        try {
                            startActivityForResult(intent, IMPORT_BACKUP_REQUEST);
                        } catch (android.content.ActivityNotFoundException notFound) {
                            Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                            fallback.addCategory(Intent.CATEGORY_OPENABLE);
                            fallback.setType("*/*");
                            startActivityForResult(fallback, IMPORT_BACKUP_REQUEST);
                        }
                    } catch (Exception ignored) {
                        pendingBackupImportRequestId = null;
                        postEvent("gdut-backup-import", requestId, false, null, "无法打开文件选择器");
                    }
                }
            );
            return true;
        }

        @JavascriptInterface
        public boolean openExactAlarmSettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.openExactAlarmSettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openBatterySettings() {
            if (destroyed || !pageTrusted) return false;
            try {
                return FocusScheduler.openBatterySettings(getApplicationContext());
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String schoolSyncWarning() {
            // JS bridge callbacks run off the UI thread. Read only the shared pause flag.
            return SchoolGuard.warning(MainActivity.this,BASE_URL);
        }

        @JavascriptInterface
        public boolean serialAcademicReads() {
            android.app.ActivityManager am=(android.app.ActivityManager)getSystemService(ACTIVITY_SERVICE);
            return am==null || am.isLowRamDevice() || am.getMemoryClass()<=192;
        }

        @JavascriptInterface
        public void openAcademic(String kind, String requestId) {
            if (!"cet".equals(kind) && !"plan".equals(kind)) return;
            runOnUiThread(() -> {
                if (destroyed || webView == null || !isTrustedPage()) return;
                AcademicReader previous = academicReaders.get(kind);
                if (previous != null) previous.dispose();
                AcademicReader next = new AcademicReader(kind, requestId);
                academicReaders.put(kind, next);
                next.start();
            });
        }

        @JavascriptInterface
        public void openLogin() {
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    try {
                        if (!isTrustedPage()) {
                            dispatchLoginFailure("页面来源校验失败，请重新打开 App。");
                            return;
                        }
                        String warning=SchoolGuard.warning(MainActivity.this,SchoolGuard.LOGIN);
                        if (warning==null) warning=SchoolGuard.warning(MainActivity.this,API_PREFIX);
                        if (warning!=null) {dispatchLoginFailure(warning);return;}
                        Intent loginIntent = new Intent(MainActivity.this, LoginActivity.class);
                        loginIntent.putExtra(
                            LoginActivity.EXTRA_DARK_THEME,
                            userDarkTheme != null ? userDarkTheme : isSystemDark()
                        );
                        startActivityForResult(loginIntent, LOGIN_REQUEST);
                    } catch (Exception error) {
                        String detail = error.getMessage();
                        dispatchLoginFailure(
                            detail == null || detail.isEmpty()
                                ? "无法打开学校登录页，请重新安装 App 后重试。"
                                : "无法打开学校登录页：" + detail
                        );
                    }
                }
            );
        }

        @JavascriptInterface
        public void fetchTimetable(String semester, String requestId) {
            if (semester == null || !semester.matches("\\d{6}")) return;
            if (requestId == null || !requestId.matches("schedule-\\d{12,16}")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed) return;
                    if (!isTrustedPage()) {
                        postEvent(requestId, false, null, "页面来源校验失败，请重新打开 App");
                        return;
                    }
                    submitTask(
                        executor,
                        () -> {
                            Future<String> fullTask = null;
                            Future<Integer> weekTask = null;
                            Future<String> calendarTask = null;
                            try {
                                fullTask = parallelRequestExecutor.submit(
                                    () -> request(API_PREFIX + semester)
                                );
                                weekTask = parallelRequestExecutor.submit(
                                    () -> currentWeek(semester)
                                );
                                int week;
                                try {
                                    week = weekTask.get(35, TimeUnit.SECONDS);
                                } catch (TimeoutException | ExecutionException ignored) {
                                    weekTask.cancel(true);
                                    week = estimateWeekForSemester(semester);
                                }
                                // The two requests share an endpoint. Do not send a second
                                // request if the full timetable has already failed.
                                String full = fullTask.get(35, TimeUnit.SECONDS);
                                final int resolvedWeek = week;
                                calendarTask = parallelRequestExecutor.submit(
                                    () -> request(API_PREFIX + semester + "&zc=" + resolvedWeek)
                                );
                                String calendar = calendarTask.get(35, TimeUnit.SECONDS);
                                if (isHtmlResponse(full) || isHtmlResponse(calendar)) {
                                    throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
                                }
                                JSONObject response = new JSONObject();
                                response.put("full", full);
                                response.put("calendar", calendar);
                                response.put("week", week);
                                postEvent(requestId, true, response.toString(), null);
                            } catch (Exception error) {
                                Throwable cause =
                                    error instanceof ExecutionException && error.getCause() != null
                                        ? error.getCause()
                                        : error;
                                String message = cause.getMessage();
                                postEvent(requestId, false, null, message == null ? "课表请求失败" : message);
                            } finally {
                                if (fullTask != null) fullTask.cancel(true);
                                if (weekTask != null) weekTask.cancel(true);
                                if (calendarTask != null) calendarTask.cancel(true);
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void fetchExams(String semester, String requestId) {
            if (semester == null || !semester.matches("\\d{6}")) return;
            if (requestId == null || !requestId.matches("exams-\\d{12,16}")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed) return;
                    if (!isTrustedPage()) {
                        postEvent(
                            "gdut-exams",
                            requestId,
                            false,
                            null,
                            "页面来源校验失败，请重新打开 App"
                        );
                        return;
                    }
                    submitTask(
                        executor,
                        () -> {
                            try {
                                JSONArray rows = new JSONArray();
                                int total = -1;
                                boolean complete = false;
                                java.util.Set<String> examPages = new java.util.HashSet<>();
                                for (int page = 1; page <= 50; page++) {
                                    String response = requestPost(
                                        EXAM_API,
                                        "xnxqdm=" + semester + "&page=" + page + "&rows=50"
                                    );
                                    JSONObject pageData = parseJsonObjectResponse(response);
                                    int reportedTotal = pageData.optInt("total", -1);
                                    if (!pageData.optBoolean("success", true) || (total >= 0 && reportedTotal >= 0 && total != reportedTotal))
                                        throw new IllegalStateException("考试安排读取不完整，请重试");
                                    if (reportedTotal >= 0) total = reportedTotal;
                                    JSONArray pageRows = pageData.optJSONArray("rows");
                                    if (pageRows == null) throw new IllegalStateException("考试列表缺失，请重试");
                                    int pageCount = pageRows.length();
                                    // Check transport completeness on raw rows before JS deduplicates exams.
                                    if (pageCount > 0 && !examPages.add(pageRows.toString()))
                                        throw new IllegalStateException("考试分页重复，请重试");
                                    for (int index = 0; index < pageCount; index++) {
                                        JSONObject item = pageRows.optJSONObject(index);
                                        if (item == null)
                                            throw new IllegalStateException("考试安排数据重复或异常，请重试");
                                        rows.put(item);
                                    }
                                    if (total >= 0 ? rows.length() == total : pageCount < 50) {
                                        complete = true;
                                        break;
                                    }
                                    if (pageCount == 0 || (total >= 0 && rows.length() > total)) break;
                                }
                                if (!complete || (total < 0 && rows.length() == 0))
                                    throw new IllegalStateException("考试安排读取不完整，请重试");
                                JSONObject result = new JSONObject();
                                result.put("rows", rows);
                                result.put("total", total >= 0 ? total : rows.length());
                                postEvent("gdut-exams", requestId, true, result.toString(), null);
                            } catch (Exception error) {
                                String message = error.getMessage();
                                postEvent(
                                    "gdut-exams",
                                    requestId,
                                    false,
                                    null,
                                    message == null ? "考试请求失败" : message
                                );
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void fetchGrades(String requestId) {
            if (requestId == null || !requestId.matches("grades-\\d{12,16}")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed) return;
                    if (!isTrustedPage()) {
                        postEvent(
                            "gdut-grades",
                            requestId,
                            false,
                            null,
                            "页面来源校验失败，请重新打开 App"
                        );
                        return;
                    }
                    submitTask(
                        executor,
                        () -> {
                            try {
                                long until = android.os.SystemClock.elapsedRealtime() + 72000;
                                DetailRequest ticket = new DetailRequest();
                                DetailRequest previous = activeDetail.getAndSet(ticket);
                                if (previous != null) previous.cancel();
                                java.util.concurrent.Future<GradePageSet> detailJob =
                                    gradeWorkers.submit(() -> {
                                        detailContext.set(ticket);
                                        try { return readGrades(true, "", "", until); }
                                        finally {
                                            detailContext.remove();
                                            activeDetail.compareAndSet(ticket, null);
                                        }
                                    });
                                GradePageSet main = readGrades(false, "", "", until);
                                GradePageSet details;
                                try {
                                    details = detailJob.get(Math.max(1, until - android.os.SystemClock.elapsedRealtime()),
                                        java.util.concurrent.TimeUnit.MILLISECONDS);
                                } catch (Exception failure) {
                                    ticket.cancel();
                                    detailJob.cancel(true);
                                    details = new GradePageSet();
                                }
                                if (main.rows.length() == 0 && details.rows.length() == 0
                                    && (!main.complete || !details.complete)) {
                                    if (main.pause!=null || details.pause!=null)
                                        throw new SchoolGuard.Pause(main.pause!=null?main.pause:details.pause);
                                    throw new IllegalStateException(main.expired || details.expired
                                        ? SESSION_EXPIRED_MESSAGE : "成绩未读取完整，请重试");
                                }
                                repairGradeTerms(main, details, until);
                                JSONArray rows = main.rows;
                                boolean minorComplete = false;
                                try {
                                    GradePageSet minor = readGrades(false, "", "02", until);
                                    minorComplete = minor.complete;
                                    JSONArray minorRows = minor.rows;
                                    if (minorRows != null && minorRows.length() > 0) {
                                        // A server may ignore the plan filter. Never manufacture plan metadata.
                                        java.util.Map<String, JSONObject> byId = new java.util.HashMap<>();
                                        for (int i = 0; i < rows.length(); i++) {
                                            JSONObject item = rows.optJSONObject(i);
                                            if (item == null) continue;
                                            String id = item.optString("cjdm", "").trim();
                                            if (!id.isEmpty()) byId.put(item.optString("xnxqdm","").trim()+"|"+id, item);
                                        }
                                        for (int i = 0; i < minorRows.length(); i++) {
                                            JSONObject item = minorRows.optJSONObject(i);
                                            if (item == null) continue;
                                            String id = item.optString("cjdm", "").trim();
                                            String code = item.optString("jhlxdm", "").trim();
                                            String plan = item.optString("jhlxmc", "").trim();
                                            if (id.isEmpty() || plan.contains("主修")
                                                || !("02".equals(code) || "2".equals(code) || plan.contains("辅修"))) continue;
                                            JSONObject existing = byId.get(item.optString("xnxqdm","").trim()+"|"+id);
                                            if (existing == null) {
                                                rows.put(item);
                                                byId.put(item.optString("xnxqdm","").trim()+"|"+id, item);
                                            } else if (existing.optString("kcmc","").trim().equals(item.optString("kcmc","").trim())
                                                    && existing.optString("kcbh","").trim().equals(item.optString("kcbh","").trim())
                                                    && existing.optString("jhlxdm", "").trim().isEmpty()
                                                    && existing.optString("jhlxmc", "").trim().isEmpty()) {
                                                existing.put("jhlxdm", code);
                                                existing.put("jhlxmc", plan);
                                            }
                                        }
                                    }
                                } catch (Exception ignored) {
                                    // Optional minor-track probe failure must not block normal grade sync.
                                }
                                SchoolGuard.check(MainActivity.this,BASE_URL);
                                boolean detailsAvailable = details.complete;
                                JSONObject result = new JSONObject();
                                result.put("detailsAvailable", detailsAvailable);
                                result.put("mainComplete", main.complete && (main.rows.length() > 0 || details.rows.length() == 0));
                                result.put("minorComplete", minorComplete);
                                result.put("detailRows", details.rows);
                                result.put("rows", rows);
                                result.put("total", rows.length());
                                postEvent("gdut-grades", requestId, true, result.toString(), null);
                            } catch (Exception error) {
                                String message = error.getMessage();
                                postEvent(
                                    "gdut-grades",
                                    requestId,
                                    false,
                                    null,
                                    message == null ? "成绩请求失败" : message
                                );
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void fetchClassrooms(
            String semester,
            String campus,
            String building,
            String week,
            String weekday,
            boolean includeInventory,
            String requestId
        ) {
            if (requestId == null || !requestId.matches("rooms-\\d{12,16}")) return;
            String safeTerm = semester != null && semester.matches("\\d{6}") ? semester : "";
            String safeCampus = campus != null && campus.matches("\\d{1,12}") ? campus : "";
            String safeBuilding = building != null && building.matches("\\d{1,12}") ? building : "";
            String safeWeek = week != null && week.matches("\\d{1,2}") ? week : "";
            String safeWeekday = weekday != null && weekday.matches("[1-7]") ? weekday : "";
            if (safeTerm.isEmpty() || safeBuilding.isEmpty() || safeWeek.isEmpty() || safeWeekday.isEmpty()) {
                postEvent("gdut-classrooms", requestId, false, null, "查询参数无效");
                return;
            }
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed) return;
                    if (!isTrustedPage()) {
                        postEvent("gdut-classrooms", requestId, false, null, "页面来源校验失败，请重新打开 App");
                        return;
                    }
                    submitTask(
                        executor,
                        () -> {
                            try {
                                JSONArray dayRows = new JSONArray();
                                int total = -1;
                                for (int page = 1; page <= 12; page++) {
                                    String body = "xnxqdm=" + safeTerm
                                        + "&xqdm=" + safeCampus
                                        + "&jzwdm=" + safeBuilding
                                        + "&zc=" + safeWeek
                                        + "&xq=" + safeWeekday
                                        + "&page=" + page
                                        + "&rows=200";
                                    String response = requestPost(CLASSROOM_LIST_API, body);
                                    JSONObject pageData = parseJsonObjectResponse(response);
                                    int reportedTotal = pageData.optInt("total", -1);
                                    if (reportedTotal >= 0) total = reportedTotal;
                                    JSONArray pageRows = pageData.optJSONArray("rows");
                                    int count = pageRows == null ? 0 : pageRows.length();
                                    for (int i = 0; i < count; i++) {
                                        dayRows.put(pageRows.get(i));
                                    }
                                    if (count == 0) break;
                                    if (total >= 0 && dayRows.length() >= total) break;
                                    if (total < 0 && count < 200) break;
                                }

                                JSONArray inventoryRooms = new JSONArray();
                                if (includeInventory) {
                                    java.util.LinkedHashSet<String> roomSet = new java.util.LinkedHashSet<>();
                                    for (int page = 1; page <= 3; page++) {
                                        String invBody = "xnxqdm=" + safeTerm
                                            + "&xqdm=" + safeCampus
                                            + "&jzwdm=" + safeBuilding
                                            + "&page=" + page
                                            + "&rows=300";
                                        String invResp = requestPost(CLASSROOM_LIST_API, invBody);
                                        JSONObject invData = parseJsonObjectResponse(invResp);
                                        JSONArray invRows = invData.optJSONArray("rows");
                                        int invCount = invRows == null ? 0 : invRows.length();
                                        for (int i = 0; i < invCount; i++) {
                                            JSONObject row = invRows.optJSONObject(i);
                                            if (row == null) continue;
                                            String room = row.optString("jxcdmc", "").trim();
                                            if (!room.isEmpty()) roomSet.add(room);
                                        }
                                        if (invCount < 300) break;
                                    }
                                    for (String r : roomSet) inventoryRooms.put(r);
                                }

                                JSONObject out = new JSONObject();
                                out.put("dayRows", dayRows);
                                out.put("inventoryRooms", inventoryRooms);
                                postEvent("gdut-classrooms", requestId, true, out.toString(), null);
                            } catch (Exception error) {
                                String message = error.getMessage();
                                postEvent(
                                    "gdut-classrooms",
                                    requestId,
                                    false,
                                    null,
                                    message == null ? "空教室查询失败" : message
                                );
                            }
                        }
                    );
                }
            );
        }

        @JavascriptInterface
        public void fetchCreditAudit(String requestId) {
            if (requestId == null || !requestId.matches("audit-\\d{12,16}")) return;
            WebView view = webView;
            if (view == null) return;
            view.post(
                () -> {
                    if (destroyed) return;
                    if (!isTrustedPage()) {
                        postEvent("gdut-credit-audit", requestId, false, null, "页面来源校验失败，请重新打开 App");
                        return;
                    }
                    submitTask(
                        executor,
                        () -> {
                            try {
                                String response = requestPost(CREDIT_AUDIT_API, "");
                                postEvent("gdut-credit-audit", requestId, true, response, null);
                            } catch (Exception error) {
                                String message = error.getMessage();
                                postEvent(
                                    "gdut-credit-audit",
                                    requestId,
                                    false,
                                    null,
                                    message == null ? "培养方案学分读取失败" : message
                                );
                            }
                        }
                    );
                }
            );
        }
    }

    private static boolean isMaskedGradeScore(String raw) {
        if (raw == null) return true;
        String text = raw.trim();
        if (text.isEmpty() || "null".equalsIgnoreCase(text)) return true;
        if (text.equals("-") || text.equals("--") || text.equals("—") || text.matches("^\\*+$")) {
            return true;
        }
        return text.contains("评教")
            || text.contains("评价")
            || text.contains("隐藏")
            || text.contains("未公开")
            || text.contains("待公布")
            || text.contains("待审核")
            || text.contains("未注册");
    }

    private static final class GradePageSet {
        final JSONArray rows = new JSONArray();
        final java.util.Map<String, JSONObject> seen = new java.util.HashMap<>();
        boolean complete, expired;
        String pause;
        int expected = -1;

        void verifyCoverage() {
            if (expected >= 0) complete = rows.length() == expected;
        }

        boolean add(JSONObject row) {
            if (row == null || row.isNull("kcmc") || row.optString("kcmc").trim().isEmpty()) return false;
            String id = row.isNull("cjdm") ? "" : row.optString("cjdm").trim();
            String key = id.isEmpty() ? row.toString() : id + "|" + row.optString("xnxqdm")
                + "|" + row.optString("kcbh") + "|" + row.optString("ksxzmc");
            JSONObject existing = seen.get(key);
            if (existing != null) {
                if ((existing.isNull("zcj") || existing.optString("zcj").trim().matches("[-—*]*"))
                    && !row.isNull("zcj") && !isMaskedGradeScore(row.optString("zcj"))
                    && existing.optString("kcmc").equals(row.optString("kcmc"))) {
                    try { for (String field : new String[]{"zcj","cjjd","cj1","cj2","cj3","cj4","bl1","bl2","bl3","bl4"})
                        if (!row.isNull(field)) existing.put(field, row.opt(field));
                    } catch (org.json.JSONException ignored) { }
                }
                return false;
            }
            seen.put(key, row);
            rows.put(row);
            return true;
        }
    }

    // Restart on a different sort/page size: never splice pages from two orderings.
    private GradePageSet readGrades(boolean detail, String term, String plan, long until) {
        String[][] candidates = { { "xnxqdm", "100" }, { "cjdm", "500" }, { "xf", "50" } };
        GradePageSet best = new GradePageSet();
        for (String[] candidate : candidates) {
            int expected = -1;
            GradePageSet batch = new GradePageSet();
            java.util.Set<String> pages = new java.util.HashSet<>();
            boolean skipped = false;
            try {
                int size = Integer.parseInt(candidate[1]);
                for (int page = 1; page <= 100; page++) {
                    if (Thread.currentThread().isInterrupted() || (detailContext.get()!=null && detailContext.get().cancelled) || android.os.SystemClock.elapsedRealtime() >= until)
                        return batch.rows.length() > best.rows.length() ? batch : best;
                    String prefix = detail ? "xnxqdm=" + term + "&page="
                        : term.isEmpty() && plan.isEmpty() ? "xnxqdm=&jhlxdm=&page="
                        : "xnxqdm=" + term + "&jhlxdm=" + plan + "&page=";
                    String body = prefix + page + "&rows=" + size + "&sort=" + candidate[0]
                        + ("xnxqdm".equals(candidate[0]) ? "&order=asc" : "&order=desc");
                    JSONObject parsed = parseJsonObjectResponse(requestPost(detail ? GRADE_DETAIL_API : GRADE_API, body));
                    if (parsed.optJSONArray("rows") == null || !parsed.optBoolean("success", true)) break;
                    JSONArray part = parsed.optJSONArray("rows");
                    int reported = parsed.optInt("total", -1);
                    if (reported>=0 && expected>=0 && reported!=expected) break;
                    if (reported>=0) expected=reported;
                    batch.expected = expected;
                    if (part.length() > 0 && !pages.add(part.toString())) break;
                    for (int n = 0; n < part.length(); n++) {
                        if (!batch.add(part.optJSONObject(n))) skipped = true;
                    }
                    batch.verifyCoverage();
                    if (expected < 0 && part.length() == 0 && !skipped && batch.rows.length() > 0)
                        batch.complete = true;
                    if (batch.complete) return batch;
                    if (part.length() == 0 || (expected >= 0 && batch.rows.length() > expected)) break;
                }
            } catch (Exception ex) {
                if (ex instanceof SchoolGuard.Pause) {
                    if(batch.rows.length()>best.rows.length())best=batch;
                    best.pause=ex.getMessage();
                    break;
                }
                if (ex instanceof java.io.IOException || String.valueOf(ex.getMessage()).contains("HTTP ")) {
                    return batch.rows.length()>best.rows.length()?batch:best;
                }
                batch.expired = SESSION_EXPIRED_MESSAGE.equals(ex.getMessage());
            }
            if (batch.rows.length() > best.rows.length()) best = batch;
            if (batch.expired) { best.expired = true; break; }
            if (!term.isEmpty() || !plan.isEmpty()) break;
        }
        return best;
    }

    private void repairGradeTerms(GradePageSet main, GradePageSet details, long until) {
        java.util.Set<String> terms = new java.util.TreeSet<>(java.util.Collections.reverseOrder());
        // A successful empty review page does not prove coverage of known semesters.
        boolean emptyReview = details.rows.length() == 0 && main.rows.length() > 0;
        if (emptyReview) details.complete = false;
        boolean recoveredAll = emptyReview && !details.expired;
        java.util.Set<String> available = new java.util.HashSet<>();
        for (int n = 0; n < details.rows.length(); n++) {
            JSONObject r = details.rows.optJSONObject(n);
            if (!r.isNull("cjdm") && !isMaskedGradeScore(r.optString("zcj")))
                available.add(r.optString("cjdm") + "|" + r.optString("xnxqdm") + "|" + r.optString("kcmc"));
            if (!main.complete) terms.add(r.optString("xnxqdm"));
        }
        for (int n = 0; n < main.rows.length(); n++) {
            JSONObject r = main.rows.optJSONObject(n);
            if (!main.complete || !details.complete || (isMaskedGradeScore(r.optString("zcj"))
                && !available.contains(r.optString("cjdm") + "|" + r.optString("xnxqdm") + "|" + r.optString("kcmc")))) terms.add(r.optString("xnxqdm"));
        }
        int budget = 6;
        for (String term : terms) {
            if (!term.matches("[0-9]{6}")) { recoveredAll = false; continue; }
            for (GradePageSet target : new GradePageSet[] {main, details}) {
                if (target.expired || target.pause!=null || (target == main && main.complete)) continue;
                if (budget-- <= 0 || android.os.SystemClock.elapsedRealtime() >= until) return;
                GradePageSet supplement = readGrades(target == details, term, "", until);
                if (supplement.pause!=null) { target.pause=supplement.pause; continue; }
                int beforeRepair = target.rows.length();
                for (int n = 0; n < supplement.rows.length(); n++) {
                    JSONObject item = supplement.rows.optJSONObject(n);
                    if (term.equals(item.optString("xnxqdm"))) target.add(item);
                }
                if (emptyReview && target == details) {
                    recoveredAll &= supplement.complete && supplement.rows.length() > 0
                        && details.rows.length() - beforeRepair == supplement.rows.length();
                } else if (!target.complete) target.verifyCoverage();
            }
        }
        if (emptyReview) details.complete = recoveredAll && details.rows.length() > 0;
    }

    private void importBackgroundMedia(String requestId, Uri source) {
        synchronized (backgroundFileLock) {
            File target = null;
            File temp = null;
            try {
            String mimeType = getContentResolver().getType(source);
            String displayName = queryDisplayName(source);
            String mediaType = "";
            if (mimeType != null) {
                if (mimeType.startsWith("image/")) mediaType = "image";
                else if (mimeType.startsWith("video/")) mediaType = "video";
            }
            if (mediaType.isEmpty()) {
                String lowerName = displayName.toLowerCase();
                if (
                    lowerName.endsWith(".jpg") ||
                    lowerName.endsWith(".jpeg") ||
                    lowerName.endsWith(".png") ||
                    lowerName.endsWith(".webp") ||
                    lowerName.endsWith(".gif")
                ) {
                    mediaType = "image";
                } else if (
                    lowerName.endsWith(".mp4") ||
                    lowerName.endsWith(".webm") ||
                    lowerName.endsWith(".mkv")
                ) {
                    mediaType = "video";
                }
            }
            if (mediaType.isEmpty()) {
                throw new IllegalArgumentException("请选择图片或视频文件");
            }

            long durationMs = 0;
            if ("video".equals(mediaType)) {
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(this, source);
                    String duration = retriever.extractMetadata(
                        MediaMetadataRetriever.METADATA_KEY_DURATION
                    );
                    durationMs = duration == null ? 0 : Long.parseLong(duration);
                } finally {
                    retriever.release();
                }
                if (durationMs <= 0) {
                    throw new IllegalArgumentException("无法读取视频时长");
                }
                if (durationMs > MAX_BACKGROUND_VIDEO_MS) {
                    throw new IllegalArgumentException("视频时长需不超过 10 秒");
                }
            }

            long declaredSize = queryFileSize(source);
            if (declaredSize > MAX_BACKGROUND_BYTES) {
                throw new IllegalArgumentException("文件过大，请选择 80 MB 以内的媒体");
            }

            File directory = new File(getFilesDir(), "backgrounds");
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IllegalStateException("无法创建背景缓存目录");
            }
            String extension = extensionFor(mimeType, displayName, mediaType);
            temp = File.createTempFile("background-", ".part", directory);
            long copied = 0;
            try (
                InputStream input = getContentResolver().openInputStream(source);
                OutputStream output = new FileOutputStream(temp)
            ) {
                if (input == null) throw new IllegalStateException("无法读取所选文件");
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    copied += read;
                    if (copied > MAX_BACKGROUND_BYTES) {
                        throw new IllegalArgumentException(
                            "文件过大，请选择 80 MB 以内的媒体"
                        );
                    }
                    output.write(buffer, 0, read);
                }
            }
            if (copied <= 0) throw new IllegalStateException("所选文件为空");

            target = new File(
                directory,
                "background-" + System.currentTimeMillis() + extension
            );
            if (!temp.renameTo(target)) {
                throw new IllegalStateException("无法保存背景文件");
            }
            if (pageFinishedOnce) {
                deleteBackgroundFiles(target);
            }
            dispatchBackgroundMediaSuccess(
                requestId,
                mediaType,
                Uri.fromFile(target).toString(),
                durationMs,
                displayName
            );
        } catch (Exception error) {
            if (target != null) target.delete();
            dispatchBackgroundMediaError(
                requestId,
                error.getMessage() == null ? "背景导入失败" : error.getMessage()
            );
        } finally {
            if (temp != null && temp.exists()) temp.delete();
        }
        }
    }

    private long queryFileSize(Uri uri) {
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(
                uri,
                new String[] { OpenableColumns.SIZE },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (index >= 0 && !cursor.isNull(index)) return cursor.getLong(index);
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        return -1;
    }

    private String queryDisplayName(Uri uri) {
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(
                uri,
                new String[] { OpenableColumns.DISPLAY_NAME },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0 && !cursor.isNull(index)) {
                    String name = cursor.getString(index);
                    if (name != null && !name.trim().isEmpty()) return name.trim();
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        return "自定义背景";
    }

    private String extensionFor(String mimeType, String displayName, String mediaType) {
        if (mimeType != null) {
            String extension = MimeTypeMap.getSingleton()
                .getExtensionFromMimeType(mimeType);
            if (extension != null && !extension.isEmpty()) return "." + extension;
        }
        String lowerName = displayName.toLowerCase();
        int dot = lowerName.lastIndexOf('.');
        if (dot >= 0 && dot < lowerName.length() - 1) {
            String extension = lowerName.substring(dot);
            if (extension.matches("\\.[a-z0-9]{1,5}")) return extension;
        }
        return "video".equals(mediaType) ? ".mp4" : ".jpg";
    }

    private void deleteBackgroundFiles(File keep) {
        synchronized (backgroundFileLock) {
            File directory = new File(getFilesDir(), "backgrounds");
            File[] files = directory.listFiles();
            if (files == null) return;
            for (File file : files) {
                if (keep != null && file.getAbsoluteFile().equals(keep.getAbsoluteFile())) {
                    continue;
                }
                file.delete();
            }
        }
    }

    private void dispatchBackgroundMediaSuccess(
        String requestId,
        String mediaType,
        String uri,
        long durationMs,
        String displayName
    ) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("requestId", requestId);
            detail.put("success", true);
            detail.put("mediaType", mediaType);
            detail.put("uri", uri);
            detail.put("durationMs", durationMs);
            detail.put("displayName", displayName);
            dispatchCustomEvent("gdut-background-media", detail);
        } catch (Exception ignored) {
        }
    }

    private void dispatchBackgroundMediaError(String requestId, String message) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("requestId", requestId);
            detail.put("success", false);
            detail.put("message", message);
            dispatchCustomEvent("gdut-background-media", detail);
        } catch (Exception ignored) {
        }
    }

    private void dispatchWidgetBackgroundEvent(
        String requestId,
        boolean success,
        String message,
        String previewDataUrl
    ) {
        try {
            JSONObject detail = new JSONObject(WidgetDataStore.getWidgetAppearanceJson(this));
            detail.put("requestId", requestId);
            detail.put("success", success);
            if (message != null) detail.put("message", message);
            if (previewDataUrl != null) detail.put("previewDataUrl", previewDataUrl);
            dispatchCustomEvent("gdut-widget-background", detail);
        } catch (Exception ignored) {
        }
    }

    private void dispatchWidgetBackgroundEvent(String requestId, boolean success, String message) {
        dispatchWidgetBackgroundEvent(requestId, success, message, null);
    }

    private String readWidgetImageDataUrlLocked(java.io.File file) {
        if (file == null || !file.exists()) return "";
        try (
            java.io.FileInputStream fis = new java.io.FileInputStream(file);
            ByteArrayOutputStream baos = new ByteArrayOutputStream()
        ) {
            byte[] buf = new byte[8192];
            int read;
            while ((read = fis.read(buf)) > 0) {
                baos.write(buf, 0, read);
            }
            return "data:image/jpeg;base64,"
                + android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Exception ignored) {
            return "";
        }
    }

    private void copyFile(java.io.File src, java.io.File dst) throws Exception {
        try (
            InputStream in = new java.io.FileInputStream(src);
            FileOutputStream out = new FileOutputStream(dst)
        ) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private void renderCroppedWidgetBackground(
        java.io.File sourceFile,
        java.io.File outFile,
        int scalePercent,
        int offsetX,
        int offsetY
    ) {
        android.graphics.Bitmap src = android.graphics.BitmapFactory.decodeFile(
            sourceFile.getAbsolutePath()
        );
        if (src == null) return;
        final int outW = 480;
        final int outH = 280;
        android.graphics.Bitmap out = android.graphics.Bitmap.createBitmap(
            outW,
            outH,
            android.graphics.Bitmap.Config.RGB_565
        );
        try {
            android.graphics.Canvas canvas = new android.graphics.Canvas(out);
            float baseScale = Math.max(
                (float) outW / src.getWidth(),
                (float) outH / src.getHeight()
            );
            float userScale = Math.max(1.0f, Math.min(2.5f, scalePercent / 100f));
            float totalScale = baseScale * userScale;
            float dx = (outW - src.getWidth() * totalScale) / 2f + (offsetX / 100f) * outW * 0.35f;
            float dy = (outH - src.getHeight() * totalScale) / 2f + (offsetY / 100f) * outH * 0.35f;
            android.graphics.Matrix matrix = new android.graphics.Matrix();
            matrix.postScale(totalScale, totalScale);
            matrix.postTranslate(dx, dy);
            android.graphics.Paint paint = new android.graphics.Paint(
                android.graphics.Paint.ANTI_ALIAS_FLAG | android.graphics.Paint.FILTER_BITMAP_FLAG
            );
            canvas.drawBitmap(src, matrix, paint);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                out.compress(android.graphics.Bitmap.CompressFormat.JPEG, 86, fos);
                fos.flush();
            }
        } catch (Exception ignored) {
        } finally {
            src.recycle();
            out.recycle();
        }
    }

    private int readExifRotationDegrees(Uri source) {
        try (InputStream is = getContentResolver().openInputStream(source)) {
            if (is == null) return 0;
            ExifInterface exif = new ExifInterface(is);
            int orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
            switch (orientation) {
                case ExifInterface.ORIENTATION_ROTATE_90:
                    return 90;
                case ExifInterface.ORIENTATION_ROTATE_180:
                    return 180;
                case ExifInterface.ORIENTATION_ROTATE_270:
                    return 270;
                default:
                    return 0;
            }
        } catch (Exception ignored) {
            return 0;
        }
    }

    private void importWidgetBackgroundImage(String requestId, Uri source) {
        try {
            int rotationDegrees = readExifRotationDegrees(source);
            android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = getContentResolver().openInputStream(source)) {
                if (is == null) {
                    dispatchWidgetBackgroundEvent(requestId, false, "无法读取所选图片");
                    return;
                }
                android.graphics.BitmapFactory.decodeStream(is, null, bounds);
            }
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            if (maxDim <= 0) {
                dispatchWidgetBackgroundEvent(requestId, false, "图片格式无效");
                return;
            }
            int sample = 1;
            while (maxDim / sample > 640) {
                sample *= 2;
            }
            android.graphics.BitmapFactory.Options decodeOpts = new android.graphics.BitmapFactory.Options();
            decodeOpts.inSampleSize = sample;
            android.graphics.Bitmap decoded;
            try (InputStream is = getContentResolver().openInputStream(source)) {
                if (is == null) {
                    dispatchWidgetBackgroundEvent(requestId, false, "无法读取所选图片");
                    return;
                }
                decoded = android.graphics.BitmapFactory.decodeStream(is, null, decodeOpts);
            }
            if (decoded == null) {
                dispatchWidgetBackgroundEvent(requestId, false, "图片解码失败");
                return;
            }
            if (rotationDegrees != 0) {
                android.graphics.Matrix rotMatrix = new android.graphics.Matrix();
                rotMatrix.postRotate(rotationDegrees);
                android.graphics.Bitmap rotated = android.graphics.Bitmap.createBitmap(
                    decoded,
                    0,
                    0,
                    decoded.getWidth(),
                    decoded.getHeight(),
                    rotMatrix,
                    true
                );
                if (rotated != decoded) {
                    decoded.recycle();
                    decoded = rotated;
                }
            }
            int w = decoded.getWidth();
            int h = decoded.getHeight();
            int curMax = Math.max(w, h);
            android.graphics.Bitmap finalBmp = decoded;
            if (curMax > 480) {
                float ratio = 480f / curMax;
                finalBmp = android.graphics.Bitmap.createScaledBitmap(
                    decoded,
                    Math.max(1, Math.round(w * ratio)),
                    Math.max(1, Math.round(h * ratio)),
                    true
                );
                if (finalBmp != decoded) decoded.recycle();
            }
            String previewUrl;
            synchronized (widgetFileLock) {
                java.io.File outFile = WidgetStyleHelper.widgetBgDraftFile(this);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    finalBmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, fos);
                    fos.flush();
                } finally {
                    finalBmp.recycle();
                }
                previewUrl = readWidgetImageDataUrlLocked(outFile);
            }
            dispatchWidgetBackgroundEvent(requestId, true, null, previewUrl);
        } catch (Exception error) {
            dispatchWidgetBackgroundEvent(
                requestId,
                false,
                error.getMessage() == null ? "小组件背景导入失败" : error.getMessage()
            );
        }
    }

    private void flushDeferredEvent() {
        String eventName = deferredEventName;
        JSONObject detail = deferredEventDetail;
        deferredEventName = null;
        deferredEventDetail = null;
        if (eventName != null && detail != null) {
            dispatchCustomEvent(eventName, detail);
        }
    }

    private void dispatchCustomEvent(String eventName, JSONObject detail) {
        WebView view = webView;
        if (destroyed || view == null) return;
        view.post(
            () -> {
                if (destroyed || webView == null) return;
                if (!pageFinishedOnce) {
                    deferredEventName = eventName;
                    deferredEventDetail = detail;
                    return;
                }
                if (!isTrustedPage()) return;
                try {
                    String script =
                        "window.dispatchEvent(new CustomEvent(" +
                        JSONObject.quote(eventName) +
                        ",{detail:JSON.parse(" +
                        JSONObject.quote(detail.toString()) +
                        ")}));";
                    webView.evaluateJavascript(script, null);
                } catch (Exception ignored) {
                }
            }
        );
    }

    private static boolean isTrustedAppUrl(String url) {
        if (url == null || url.isEmpty() || url.contains("..")) return false;
        int end = url.length();
        int q = url.indexOf('?');
        int h = url.indexOf('#');
        if (q >= 0 && q < end) end = q;
        if (h >= 0 && h < end) end = h;
        String base = url.substring(0, end);
        return APP_URL.equals(base);
    }

    private boolean isTrustedPage() {
        String current = webView == null ? null : webView.getUrl();
        return isTrustedAppUrl(current);
    }

    private static int estimateWeekForSemester(String semester) {
        java.util.Calendar base = java.util.Calendar.getInstance();
        base.set(java.util.Calendar.HOUR_OF_DAY, 0);
        base.set(java.util.Calendar.MINUTE, 0);
        base.set(java.util.Calendar.SECOND, 0);
        base.set(java.util.Calendar.MILLISECOND, 0);
        if (semester != null && semester.matches("\\d{6}")) {
            int year = Integer.parseInt(semester.substring(0, 4));
            String term = semester.substring(4, 6);
            if ("02".equals(term)) {
                base.set(year + 1, java.util.Calendar.MARCH, 1);
            } else {
                base.set(year, java.util.Calendar.SEPTEMBER, 1);
            }
        } else {
            base.set(java.util.Calendar.MONTH, java.util.Calendar.SEPTEMBER);
            base.set(java.util.Calendar.DAY_OF_MONTH, 1);
        }
        int baseDow = base.get(java.util.Calendar.DAY_OF_WEEK);
        int baseOffset = (baseDow == java.util.Calendar.SUNDAY) ? 6 : (baseDow - java.util.Calendar.MONDAY);
        base.add(java.util.Calendar.DAY_OF_MONTH, -baseOffset);

        java.util.Calendar today = java.util.Calendar.getInstance();
        today.set(java.util.Calendar.HOUR_OF_DAY, 0);
        today.set(java.util.Calendar.MINUTE, 0);
        today.set(java.util.Calendar.SECOND, 0);
        today.set(java.util.Calendar.MILLISECOND, 0);
        int todayDow = today.get(java.util.Calendar.DAY_OF_WEEK);
        int todayOffset = (todayDow == java.util.Calendar.SUNDAY) ? 6 : (todayDow - java.util.Calendar.MONDAY);
        today.add(java.util.Calendar.DAY_OF_MONTH, -todayOffset);

        long diffDays = Math.round((today.getTimeInMillis() - base.getTimeInMillis()) / 86_400_000.0);
        int week = (int) Math.floor(diffDays / 7.0) + 1;
        return Math.max(1, Math.min(20, week));
    }

    private int currentWeek(String semester) {
        try {
            String page = request(WEEK_PAGE_PREFIX + semester);
            Matcher matcher = DEFAULT_WEEK.matcher(page);
            if (matcher.find()) return Integer.parseInt(matcher.group(1));
        } catch (Exception ignored) {
            // Fall through to an academic calendar estimate for the active semester.
        }
        return estimateWeekForSemester(semester);
    }

    private void postEvent(String requestId, boolean success, String text, String message) {
        postEvent("gdut-timetable", requestId, success, text, message);
    }

    private void postEvent(
        String eventName,
        String requestId,
        boolean success,
        String text,
        String message
    ) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("requestId", requestId);
            detail.put("success", success);
            if (success) detail.put("text", text);
            else detail.put("message", message);

            String script =
                "window.dispatchEvent(new CustomEvent(" +
                    JSONObject.quote(eventName) +
                    ",{detail:JSON.parse(" +
                    JSONObject.quote(detail.toString()) +
                    ")}));";
            WebView view = webView;
            if (destroyed || view == null) return;
            view.post(
                () -> {
                    if (destroyed || webView == null || !isTrustedPage()) return;
                    webView.evaluateJavascript(script, null);
                }
            );
        } catch (Exception ignored) {
            // A failed UI event does not expose any credentials.
        }
    }

    private String request(String address) throws Exception {
        return request(address, "GET", null);
    }

    private String requestPost(String address, String body) throws Exception {
        return request(address, "POST", body, null);
    }

    private String requestPost(String address, String body, String referer) throws Exception {
        return request(address, "POST", body, referer);
    }

    private static boolean isHtmlResponse(String response) {
        if (response == null) return false;
        String trimmed = response.replace("\uFEFF", "").trim();
        if (trimmed.isEmpty()) return false;
        if (trimmed.startsWith("<")) return true;
        String lower = trimmed.substring(0, Math.min(trimmed.length(), 256))
            .toLowerCase(java.util.Locale.ROOT);
        return lower.contains("<!doctype") || lower.contains("<html");
    }

    private static JSONObject parseJsonObjectResponse(String response) throws Exception {
        if (isHtmlResponse(response)) {
            throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
        }
        String trimmed = response == null ? "" : response.replace("\uFEFF", "").trim();
        try {
            return new JSONObject(trimmed);
        } catch (Exception error) {
            throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
        }
    }

    private String request(String address, String method, String body) throws Exception {
        return request(address, method, body, null);
    }

    private String request(String address, String method, String body, String referer) throws Exception {
        String cookie = CookieManager.getInstance().getCookie(
            GRADE_API.equals(address) || GRADE_DETAIL_API.equals(address) ? address : BASE_URL + "/");
        if (cookie == null || cookie.isEmpty()) {
            throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
        }

        String currentUrl = address;
        String currentBody = body;
        for (int hop = 0; hop < 5; hop += 1) {
            URL target = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(target.getProtocol())
                || !"jxfw.gdut.edu.cn".equalsIgnoreCase(target.getHost())) {
                throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
            }

            SchoolGuard.check(this,address);
            SchoolGuard.check(this,currentUrl);
            HttpURLConnection connection = (HttpURLConnection) target.openConnection();
            DetailRequest ticket = detailContext.get();
            try {
                if (ticket != null) {
                    ticket.active = connection;
                    if (ticket.cancelled) throw new java.io.InterruptedIOException();
                }
                boolean gradeRequest = GRADE_API.equals(address) || GRADE_DETAIL_API.equals(address);
                connection.setConnectTimeout(gradeRequest ? 5000 : 15_000);
                connection.setReadTimeout(gradeRequest ? 10000 : 30_000);
                connection.setRequestMethod(method);
                connection.setRequestProperty("Accept", "application/json,text/plain,*/*");
                connection.setRequestProperty("Cookie", cookie);
                connection.setRequestProperty("X-Requested-With", "XMLHttpRequest");
                if (referer != null && !referer.isEmpty()) {
                    connection.setRequestProperty("Referer", referer);
                }
                connection.setInstanceFollowRedirects(false);
                if ("POST".equals(method)) {
                    byte[] payload = (currentBody == null ? "" : currentBody).getBytes(StandardCharsets.UTF_8);
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(payload.length);
                    connection.setRequestProperty(
                        "Content-Type",
                        "application/x-www-form-urlencoded; charset=UTF-8"
                    );
                    try (OutputStream output = connection.getOutputStream()) {
                        output.write(payload);
                    }
                }

                int status = connection.getResponseCode();
                if (status>=400) {
                    SchoolGuard.report(this,address,status,null,connection.getHeaderField("Retry-After"));
                }
                cookie = mergeResponseCookies(cookie, connection);
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.isEmpty()) {
                        throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
                    }
                    URL resolved = new URL(target, location);
                    if (!"https".equalsIgnoreCase(resolved.getProtocol())
                        || !"jxfw.gdut.edu.cn".equalsIgnoreCase(resolved.getHost())) {
                        throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
                    }
                    currentUrl = resolved.toString();
                    if (status == 303 || status == 302 || status == 301) {
                        method = "GET";
                        currentBody = null;
                    }
                    continue;
                }

                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                if (status >= 400 && stream == null) {
                    SchoolGuard.check(this,address);
                    throw new IllegalStateException("教务系统返回 HTTP " + status);
                }
                if (stream == null) throw new IllegalStateException("教务系统返回空响应");

                StringBuilder output = new StringBuilder();
                try (BufferedReader reader =
                    new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    char[] buffer = new char[4096];
                    int read;
                    while ((read = reader.read(buffer)) != -1) {
                        if (output.length() + read > MAX_RESPONSE_CHARS) {
                            throw new IllegalStateException("教务系统返回数据过大");
                        }
                        output.append(buffer, 0, read);
                    }
                }

                String result = output.toString();
                if (status>=400 || !result.trim().startsWith("[") || result.contains("禁止访问系统") || result.contains("访问频") || result.contains("访问过于频繁") || result.contains("多次访问不存在页面"))
                    SchoolGuard.report(this,address,status,result,null);
                SchoolGuard.check(this,address);
                if (status >= 400) throw new IllegalStateException("教务系统返回 HTTP " + status);
                if (result.isEmpty()) throw new IllegalStateException("教务系统返回空响应");
                if (
                    result.contains("统一身份认证")
                        || result.contains("login!welcome")
                        || result.contains("authserver.gdut.edu.cn")
                ) {
                    throw new IllegalStateException(SESSION_EXPIRED_MESSAGE);
                }
                return result;
            } finally {
                if (ticket != null) ticket.active = null;
                connection.disconnect();
            }
        }
        throw new IllegalStateException("教务系统重定向次数过多");
    }

    static String mergeResponseCookies(String existingCookie, HttpURLConnection connection) {
        if (connection == null) return existingCookie;
        Map<String, List<String>> headers = connection.getHeaderFields();
        if (headers == null) return existingCookie;
        List<String> setCookies = null;
        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            if ("Set-Cookie".equalsIgnoreCase(entry.getKey())) {
                setCookies = entry.getValue();
                break;
            }
        }
        if (setCookies == null || setCookies.isEmpty()) return existingCookie;
        CookieManager manager = CookieManager.getInstance();
        for (String header : setCookies) {
            if (header == null || header.trim().isEmpty()) continue;
            try {
                manager.setCookie(BASE_URL + "/", header);
            } catch (Exception ignored) {}
        }
        String refreshed = manager.getCookie(BASE_URL + "/");
        return refreshed != null && !refreshed.isEmpty() ? refreshed : existingCookie;
    }

    private void dispatchLoginEvent(String eventName, String owner) {
        WebView view = webView;
        if (destroyed || view == null) return;
        view.post(
            () -> {
                if (destroyed || webView == null || !isTrustedPage()) return;
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(eventName) + ",{detail:{owner:" + JSONObject.quote(owner==null?"":owner) + "}}));",
                    null
                );
            }
        );
    }

    private void dispatchLoginFailure(String message) {
        WebView view = webView;
        if (view == null) return;
        view.post(
            () -> {
                if (webView == null || !isTrustedPage()) return;
                String script =
                    "window.dispatchEvent(new CustomEvent('gdut-login-error',{detail:{message:" +
                        JSONObject.quote(message == null ? "登录页打开失败" : message) +
                        "}}));";
                webView.evaluateJavascript(script, null);
            }
        );
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == LOGIN_REQUEST) {
            dispatchLoginEvent(
                resultCode == RESULT_OK ? "gdut-login-success" : "gdut-login-cancel", data==null?null:data.getStringExtra("owner")
            );
            return;
        }
        if (requestCode == BACKGROUND_REQUEST) {
            String requestId = pendingBackgroundRequestId;
            pendingBackgroundRequestId = null;
            if (requestId == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                dispatchBackgroundMediaError(requestId, "未选择背景");
                return;
            }
            Uri source = data.getData();
            submitTask(executor, () -> importBackgroundMedia(requestId, source));
            return;
        }
        if (requestCode == WIDGET_BG_REQUEST) {
            String requestId = pendingWidgetBgRequestId;
            pendingWidgetBgRequestId = null;
            if (requestId == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                dispatchWidgetBackgroundEvent(requestId, false, "未选择图片");
                return;
            }
            Uri source = data.getData();
            submitTask(executor, () -> importWidgetBackgroundImage(requestId, source));
            return;
        }
        if (requestCode == EXPORT_ICS_REQUEST) {
            String icsPath = pendingIcsFilePath;
            pendingIcsFilePath = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || icsPath == null) {
                if (icsPath != null) new File(icsPath).delete();
                return;
            }
            Uri target = data.getData();
            submitTask(
                executor,
                () -> {
                    File src = new File(icsPath);
                    try {
                        if (!src.exists()) return;
                        try (
                            InputStream input = new java.io.FileInputStream(src);
                            OutputStream output = getContentResolver().openOutputStream(target, "wt")
                        ) {
                            if (output != null) {
                                byte[] buf = new byte[8192];
                                int read;
                                while ((read = input.read(buf)) > 0) {
                                    output.write(buf, 0, read);
                                }
                                output.flush();
                            }
                        }
                    } catch (Exception ignored) {
                    } finally {
                        src.delete();
                    }
                }
            );
            return;
        }
        if (requestCode == EXPORT_BACKUP_REQUEST) {
            String backupPath = pendingBackupFilePath;
            String exportRequestId = pendingBackupExportRequestId;
            pendingBackupFilePath = null;
            pendingBackupExportRequestId = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || backupPath == null) {
                if (backupPath != null) new File(backupPath).delete();
                if (exportRequestId != null) {
                    postEvent("gdut-backup-export", exportRequestId, false, null, "已取消导出备份");
                }
                return;
            }
            Uri target = data.getData();
            submitTask(
                executor,
                () -> {
                    File src = new File(backupPath);
                    try {
                        if (!src.exists()) {
                            if (exportRequestId != null) {
                                postEvent("gdut-backup-export", exportRequestId, false, null, "临时备份文件已失效，请重试");
                            }
                            return;
                        }
                        try (
                            InputStream input = new java.io.FileInputStream(src);
                            OutputStream output = getContentResolver().openOutputStream(target, "wt")
                        ) {
                            if (output == null) {
                                throw new IllegalStateException("无法写入目标文件");
                            }
                            byte[] buf = new byte[8192];
                            int read;
                            while ((read = input.read(buf)) > 0) {
                                output.write(buf, 0, read);
                            }
                            output.flush();
                        }
                        if (exportRequestId != null) {
                            postEvent("gdut-backup-export", exportRequestId, true, "备份文件已保存成功", null);
                        }
                    } catch (Exception error) {
                        if (exportRequestId != null) {
                            String msg = error.getMessage();
                            postEvent(
                                "gdut-backup-export",
                                exportRequestId,
                                false,
                                null,
                                msg == null || msg.isEmpty() ? "保存备份失败" : "保存备份失败：" + msg
                            );
                        }
                    } finally {
                        src.delete();
                    }
                }
            );
            return;
        }
        if (requestCode == IMPORT_BACKUP_REQUEST) {
            String requestId = pendingBackupImportRequestId;
            pendingBackupImportRequestId = null;
            if (requestId == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                postEvent("gdut-backup-import", requestId, false, null, "已取消选择备份文件");
                return;
            }
            Uri source = data.getData();
            submitTask(
                executor,
                () -> {
                    try (InputStream input = getContentResolver().openInputStream(source)) {
                        if (input == null) {
                            postEvent("gdut-backup-import", requestId, false, null, "无法读取所选备份文件");
                            return;
                        }
                        java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int total = 0;
                        int read;
                        while ((read = input.read(buf)) > 0) {
                            total += read;
                            if (total > 5_000_000) {
                                postEvent("gdut-backup-import", requestId, false, null, "备份文件体积过大");
                                return;
                            }
                            baos.write(buf, 0, read);
                        }
                        String content = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                        postEvent("gdut-backup-import", requestId, true, content, null);
                    } catch (Exception error) {
                        postEvent("gdut-backup-import", requestId, false, null, "读取备份文件失败");
                    }
                }
            );
        }
    }

    private void openRequestedCourse() {
        Intent intent = getIntent();
        if (intent == null || !pageTrusted || !pageFinishedOnce || webView == null || destroyed) return;
        String target = intent.getStringExtra(CourseReminderReceiver.COURSE_TARGET);
        if (target == null || target.length() > 4096) return;
        intent.removeExtra(CourseReminderReceiver.COURSE_TARGET);
        webView.evaluateJavascript("window.onCourseTarget && window.onCourseTarget("
            + org.json.JSONObject.quote(target) + ");", null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null) {
            setIntent(intent);
            if (intent.getBooleanExtra(AppUpdateHelper.EXTRA_INSTALL_PENDING_UPDATE, false)) {
                pendingInstallFromNotification = true;
                intent.removeExtra(AppUpdateHelper.EXTRA_INSTALL_PENDING_UPDATE);
            }
        }
        WebView view = webView;
        if (destroyed || view == null || !pageTrusted || !pageFinishedOnce) return;
        openRequestedCourse();
        if (WidgetDataStore.hasCompletedTaskIds(this)) {
            view.evaluateJavascript(
                "window.onNativeTasksUpdated && window.onNativeTasksUpdated();",
                null
            );
        }
        notifyFocusStatusChanged();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        WebView view = webView;
        if (destroyed || view == null) return;
        if (WidgetDataStore.hasCompletedTaskIds(this)) {
            view.evaluateJavascript(
                "window.onNativeTasksUpdated && window.onNativeTasksUpdated();",
                null
            );
        }
        if (pageTrusted && pageFinishedOnce) {
            notifyFocusStatusChanged();
        }
        if (pendingInstallFromNotification) {
            pendingInstallFromNotification = false;
            AppUpdateHelper.cancelDownloadNotification(getApplicationContext());
            dispatchUpdateInstallLaunch();
        } else if (pendingInstallAfterPermission) {
            pendingInstallAfterPermission = false;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || getPackageManager().canRequestPackageInstalls()) {
                dispatchUpdateInstallLaunch();
            }
        }
        view.removeCallbacks(resumeRestoreTask);
        view.postDelayed(resumeRestoreTask, 2000L);
    }

    private void dispatchUpdateInstallLaunch() {
        String installState = AppUpdateHelper.launchInstaller(this);
        if ("need_install_permission".equals(installState)) {
            pendingInstallAfterPermission = true;
        }
        JSONObject detail = new JSONObject();
        try {
            detail.put("action", "install");
            detail.put("ok", "launched".equals(installState));
            detail.put("installState", installState);
        } catch (Exception ignored) {}
        dispatchCustomEvent("gdut-app-update", detail);
    }

    private void notifyFocusStatusChanged() {
        WebView view = webView;
        if (destroyed || view == null || !pageTrusted || !pageFinishedOnce) return;
        view.post(
            () -> {
                if (destroyed || webView == null || !isTrustedPage()) return;
                webView.evaluateJavascript(
                    "window.onNativeFocusResume && window.onNativeFocusResume();",
                    null
                );
            }
        );
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        String[] permissions,
        int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 3102) {
            notifyFocusStatusChanged();
            return;
        }
        if (requestCode == CALENDAR_PERMISSION_REQUEST) {
            String action = pendingCalendarAction;
            String payload = pendingCalendarPayload;
            String requestId = pendingCalendarRequestId;
            pendingCalendarAction = null;
            pendingCalendarPayload = null;
            pendingCalendarRequestId = null;

            if (CalendarSyncHelper.hasPermissions(this)) {
                if ("sync".equals(action) && payload != null && requestId != null) {
                    runCalendarSyncTask(payload, requestId);
                } else if ("clear".equals(action) && requestId != null) {
                    runCalendarClearTask(requestId);
                } else if (requestId != null) {
                    dispatchCalendarSyncStatus(requestId);
                }
            } else if (requestId != null) {
                JSONObject denied = CalendarSyncHelper.getStatus(this);
                try {
                    denied.put("ok", false);
                    denied.put("action", action == null ? "sync" : action);
                    denied.put("requestId", requestId);
                    denied.put("permissionDenied", true);
                    denied.put(
                        "error",
                        "未授予系统日历权限；可前往系统权限放行，或改用「导出带提醒 .ics」手动导入。"
                    );
                } catch (Exception ignored) {}
                postCalendarSyncEvent(denied);
            }
        }
    }

    private void dispatchCalendarSyncStatus(String requestId) {
        Context appContext = getApplicationContext();
        submitSchedulerTask(
            () -> {
                JSONObject detail = CalendarSyncHelper.getStatus(appContext);
                try {
                    detail.put("requestId", requestId);
                } catch (Exception ignored) {}
                postCalendarSyncEvent(detail);
            }
        );
    }

    private void runCalendarSyncTask(String payloadJson, String requestId) {
        Context appContext = getApplicationContext();
        submitSchedulerTask(
            () -> {
                JSONObject detail = CalendarSyncHelper.syncEvents(appContext, payloadJson, false);
                try {
                    detail.put("requestId", requestId);
                } catch (Exception ignored) {}
                postCalendarSyncEvent(detail);
            }
        );
    }

    private void runCalendarClearTask(String requestId) {
        Context appContext = getApplicationContext();
        submitSchedulerTask(
            () -> {
                JSONObject detail = CalendarSyncHelper.clearSyncedEvents(appContext);
                try {
                    detail.put("requestId", requestId);
                } catch (Exception ignored) {}
                postCalendarSyncEvent(detail);
            }
        );
    }

    private void postCalendarSyncEvent(JSONObject detail) {
        WebView view = webView;
        if (destroyed || view == null || detail == null) return;
        view.post(
            () -> {
                if (destroyed || webView == null || !isTrustedPage()) return;
                String script =
                    "window.dispatchEvent(new CustomEvent('gdut-calendar-sync',{detail:JSON.parse("
                        + JSONObject.quote(detail.toString())
                        + ")}));";
                webView.evaluateJavascript(script, null);
            }
        );
    }

    @Override
    protected void onPause() {
        activityResumed = false;
        WebView view = webView;
        if (view != null) {
            view.removeCallbacks(resumeRestoreTask);
        }
        super.onPause();
    }

    private void handleBackNavigation() {
        if (destroyed || isFinishing() || isDestroyed()) return;
        WebView view = webView;
        if (view != null && view.canGoBack()) {
            view.goBack();
            return;
        }
        if (view != null) {
            view.evaluateJavascript(
                "(function(){return Boolean(window.__gdutHandleBack && window.__gdutHandleBack());})()",
                value -> {
                    if (!"true".equals(value)) {
                        runOnUiThread(
                            () -> {
                                if (destroyed || isFinishing() || isDestroyed()) return;
                                if (updateDownloading) {
                                    moveTaskToBack(true);
                                    return;
                                }
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    finish();
                                } else {
                                    MainActivity.super.onBackPressed();
                                }
                            }
                        );
                    }
                }
            );
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            finish();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public void onBackPressed() {
        handleBackNavigation();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        for (AcademicReader r : new java.util.ArrayList<>(academicReaders.values())) r.dispose();
        pageTrusted = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            Api33Back.unregister(this, backInvokedCallback);
            backInvokedCallback = null;
        }
        if (rootContainer != null && keyboardLayoutListener != null) {
            try {
                rootContainer.getViewTreeObserver().removeOnGlobalLayoutListener(keyboardLayoutListener);
            } catch (Exception ignored) {}
            keyboardLayoutListener = null;
        }
        WebView view = webView;
        if (view != null) {
            view.removeCallbacks(resumeRestoreTask);
        }
        DetailRequest pendingDetail = activeDetail.getAndSet(null);
        if (pendingDetail != null) pendingDetail.cancel();
        gradeWorkers.shutdownNow();
        executor.shutdownNow();
        parallelRequestExecutor.shutdownNow();
        schedulerExecutor.shutdownNow();
        if (webView != null) {
            webView.stopLoading();
            webView.setWebViewClient(null);
            webView.removeJavascriptInterface("GDUTSchedule");
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) parent.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static final class Api33Back {
        static Object register(Activity activity, Runnable onBack) {
            OnBackInvokedCallback callback = onBack::run;
            activity
                .getOnBackInvokedDispatcher()
                .registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    callback
                );
            return callback;
        }

        static void unregister(Activity activity, Object token) {
            if (token instanceof OnBackInvokedCallback) {
                activity
                    .getOnBackInvokedDispatcher()
                    .unregisterOnBackInvokedCallback((OnBackInvokedCallback) token);
            }
        }
    }

    private static final class Api35Insets {
        interface DialogOpenCheck {
            boolean isDialogOpen();
        }

        interface ImeListener {
            void onImeChanged(boolean open, int bottomPx);
        }

        static void apply(View root, DialogOpenCheck dialogCheck, ImeListener listener) {
            root.setOnApplyWindowInsetsListener(
                (view, insets) -> {
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    boolean inDialog = dialogCheck != null && dialogCheck.isDialogOpen();
                    // In modal dialogs, use native padding resizing (same as v3.0.3) for rock-solid IME positioning.
                    // Outside dialogs (e.g. main-screen grade search), keep edge-to-edge so custom wallpapers never clip black.
                    view.setPadding(0, 0, 0, inDialog ? ime.bottom : 0);
                    if (listener != null) {
                        listener.onImeChanged(ime.bottom > 0, ime.bottom);
                    }
                    return insets;
                }
            );
        }
    }
}
