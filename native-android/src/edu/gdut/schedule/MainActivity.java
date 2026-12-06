package edu.gdut.schedule;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.Display;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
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
    private static final Pattern DEFAULT_WEEK =
        Pattern.compile("var\\s+val\\s*=\\s*''\\s*\\|\\|\\s*'(\\d{1,2})'");
    private static final int LOGIN_REQUEST = 3101;
    private static final int BACKGROUND_REQUEST = 3103;
    private static final int EXPORT_ICS_REQUEST = 3104;
    private static final int WIDGET_BG_REQUEST = 3105;
    private static final long MAX_BACKGROUND_BYTES = 80L * 1024L * 1024L;
    private static final long MAX_BACKGROUND_VIDEO_MS = 10_000L;

    private volatile WebView webView;
    private volatile boolean destroyed;
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private final ExecutorService parallelRequestExecutor = Executors.newFixedThreadPool(2);
    private final ExecutorService schedulerExecutor = Executors.newSingleThreadExecutor();
    private String pendingBackgroundRequestId;
    private String pendingWidgetBgRequestId;
    private String pendingIcsContent;
    private boolean customBackgroundActive;
    private Boolean userDarkTheme;
    private final Object backgroundFileLock = new Object();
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
        }
        configureWindow();
        configureWebView();
        setContentView(webView);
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
    }

    private void registerNotificationPermission() {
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

    private boolean isSystemDark() {
        int mode = getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private int appSurfaceColor(boolean dark) {
        if (customBackgroundActive) return Color.parseColor("#101318");
        return Color.parseColor(dark ? "#101318" : "#F5F7FB");
    }

    private void applySystemBars(boolean dark) {
        boolean lightIcons = dark || customBackgroundActive;
        int surfaceColor = appSurfaceColor(dark);
        getWindow().setStatusBarColor(surfaceColor);
        getWindow().setNavigationBarColor(surfaceColor);
        getWindow().getDecorView().setBackgroundColor(surfaceColor);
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            settings.setOffscreenPreRaster(true);
        }
        WebView.setWebContentsDebuggingEnabled(false);

        webView.addJavascriptInterface(new ScheduleBridge(), "GDUTSchedule");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(
            new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    if (url == null) return true;
                    if (url.startsWith(APP_ORIGIN)) return false;
                    openExternal(Uri.parse(url));
                    return true;
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (url != null && url.startsWith(APP_ORIGIN)) {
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
                            try {
                                if (webView != null) {
                                    ViewGroup parent = (ViewGroup) webView.getParent();
                                    if (parent != null) parent.removeView(webView);
                                    webView.destroy();
                                    webView = null;
                                }
                            } catch (Exception ignored) {}
                            configureWebView();
                            setContentView(webView);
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

    private final class ScheduleBridge {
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
            try {
                WidgetStyleHelper.widgetBgFile(MainActivity.this).delete();
                WidgetStyleHelper.widgetBgSourceFile(MainActivity.this).delete();
                WidgetStyleHelper.widgetBgDraftFile(MainActivity.this).delete();
                WidgetDataStore.setWidgetBgEnabled(MainActivity.this, false);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void setWidgetAppearance(int bgOpacity, int scrimAlpha) {
            WidgetDataStore.setWidgetAppearance(MainActivity.this, bgOpacity, scrimAlpha);
        }

        @JavascriptInterface
        public String getWidgetAppearance() {
            return WidgetDataStore.getWidgetAppearanceJson(MainActivity.this);
        }

        @JavascriptInterface
        public String getWidgetBackgroundPreview() {
            java.io.File src = WidgetStyleHelper.widgetBgSourceFile(MainActivity.this);
            if (src.exists()) return readWidgetImageDataUrl(src);
            return readWidgetImageDataUrl(WidgetStyleHelper.widgetBgFile(MainActivity.this));
        }

        @JavascriptInterface
        public void commitWidgetBackgroundDraft(
            int bgOpacity,
            int scrimAlpha,
            int scalePercent,
            int offsetX,
            int offsetY
        ) {
            try {
                java.io.File draft = WidgetStyleHelper.widgetBgDraftFile(MainActivity.this);
                java.io.File source = WidgetStyleHelper.widgetBgSourceFile(MainActivity.this);
                java.io.File target = WidgetStyleHelper.widgetBgFile(MainActivity.this);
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
                WidgetDataStore.setWidgetAppearance(MainActivity.this, bgOpacity, scrimAlpha);
                if (target.exists()) {
                    WidgetDataStore.setWidgetBgEnabled(MainActivity.this, true);
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void discardWidgetBackgroundDraft() {
            try {
                WidgetStyleHelper.widgetBgDraftFile(MainActivity.this).delete();
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void clearBackgroundMedia() {
            submitTask(executor, () -> deleteBackgroundFiles(null));
        }

        @JavascriptInterface
        public boolean exportIcsFile(String filename, String content) {
            if (content == null || content.isEmpty() || content.length() > 2_000_000) {
                return false;
            }
            WebView view = webView;
            if (destroyed || view == null) return false;
            String safeName =
                filename == null || filename.trim().isEmpty()
                    ? "gdut-schedule.ics"
                    : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
            view.post(
                () -> {
                    if (destroyed || !isTrustedPage()) return;
                    try {
                        pendingIcsContent = content;
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("text/calendar");
                        intent.putExtra(Intent.EXTRA_TITLE, safeName);
                        startActivityForResult(intent, EXPORT_ICS_REQUEST);
                    } catch (Exception ignored) {
                        pendingIcsContent = null;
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
        public void requestFocusStatus(String requestId) {
            if (requestId == null || !requestId.matches("focus-\\d{12,16}")) return;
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
            try {
                return FocusScheduler.showTest(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean showExamFocusTest() {
            try {
                return FocusScheduler.showExamTest(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean showCourseDayFocusTest() {
            try {
                return FocusScheduler.showCourseDayTest(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean scheduleFocusTest() {
            try {
                return FocusScheduler.showTestDelayed(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void cancelFocusTest() {
            FocusScheduler.cancelTest(MainActivity.this);
        }

        @JavascriptInterface
        public boolean pinTaskIsland(String eventJson) {
            try {
                if (eventJson == null || eventJson.trim().isEmpty()) return false;
                JSONObject event = new JSONObject(eventJson);
                return FocusNotificationDispatcher.showTimedNotice(
                    MainActivity.this,
                    event,
                    CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
                );
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void unpinTaskIsland(String taskId) {
            FocusNotificationDispatcher.cancel(
                MainActivity.this,
                CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
            );
        }

        @JavascriptInterface
        public void syncWidgetData(String widgetJson) {
            try {
                WidgetDataStore.saveWidgetData(MainActivity.this, widgetJson);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String consumeCompletedTaskIds() {
            try {
                return WidgetDataStore.consumeCompletedTaskIds(MainActivity.this);
            } catch (Exception ignored) {
                return "[]";
            }
        }

        @JavascriptInterface
        public boolean openFocusSettings() {
            try {
                return FocusScheduler.openSettings(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openBackgroundSettings() {
            try {
                return FocusScheduler.openBackgroundSettings(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openExactAlarmSettings() {
            try {
                return FocusScheduler.openExactAlarmSettings(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openBatterySettings() {
            try {
                return FocusScheduler.openBatterySettings(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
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
                                    week = 9;
                                }
                                final int resolvedWeek = week;
                                calendarTask = parallelRequestExecutor.submit(
                                    () -> request(API_PREFIX + semester + "&zc=" + resolvedWeek)
                                );
                                String full = fullTask.get(35, TimeUnit.SECONDS);
                                String calendar = calendarTask.get(35, TimeUnit.SECONDS);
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
                                for (int page = 1; page <= 50; page++) {
                                    String response = requestPost(
                                        EXAM_API,
                                        "xnxqdm=" + semester + "&page=" + page + "&rows=50"
                                    );
                                    JSONObject pageData = new JSONObject(
                                        response.replace("\uFEFF", "").trim()
                                    );
                                    int reportedTotal = pageData.optInt("total", -1);
                                    if (reportedTotal >= 0) total = reportedTotal;
                                    JSONArray pageRows = pageData.optJSONArray("rows");
                                    int pageCount = pageRows == null ? 0 : pageRows.length();
                                    for (int index = 0; index < pageCount; index++) {
                                        rows.put(pageRows.get(index));
                                    }
                                    if (pageCount == 0) break;
                                    if (total >= 0 && rows.length() >= total) break;
                                    if (total < 0 && pageCount < 50) break;
                                }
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
                                JSONArray rows = new JSONArray();
                                int total = -1;
                                for (int page = 1; page <= 200; page++) {
                                    String response = requestPost(
                                        GRADE_API,
                                        "xnxqdm=&jhlxdm=&page=" + page +
                                            "&rows=50&sort=xf&order=desc"
                                    );
                                    JSONObject pageData = new JSONObject(
                                        response.replace("\uFEFF", "").trim()
                                    );
                                    int reportedTotal = pageData.optInt("total", -1);
                                    if (reportedTotal >= 0) total = reportedTotal;
                                    JSONArray pageRows = pageData.optJSONArray("rows");
                                    int pageCount = pageRows == null ? 0 : pageRows.length();
                                    for (int index = 0; index < pageCount; index++) {
                                        rows.put(pageRows.get(index));
                                    }
                                    if (pageCount == 0) break;
                                    if (total >= 0 && rows.length() >= total) break;
                                    if (total < 0 && pageCount < 50) break;
                                }
                                JSONObject result = new JSONObject();
                                result.put("rows", rows);
                                result.put("total", total >= 0 ? total : rows.length());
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
            deleteBackgroundFiles(target);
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

    private String readWidgetImageDataUrl(java.io.File file) {
        if (file == null || !file.exists()) return "";
        try (java.io.FileInputStream fis = new java.io.FileInputStream(file)) {
            byte[] bytes = new byte[(int) file.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int read = fis.read(bytes, offset, bytes.length - offset);
                if (read < 0) break;
                offset += read;
            }
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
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

    private void importWidgetBackgroundImage(String requestId, Uri source) {
        try {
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
            java.io.File outFile = WidgetStyleHelper.widgetBgDraftFile(this);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                finalBmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, fos);
                fos.flush();
            } finally {
                finalBmp.recycle();
            }
            String previewUrl = readWidgetImageDataUrl(outFile);
            dispatchWidgetBackgroundEvent(requestId, true, null, previewUrl);
        } catch (Exception error) {
            dispatchWidgetBackgroundEvent(
                requestId,
                false,
                error.getMessage() == null ? "小组件背景导入失败" : error.getMessage()
            );
        }
    }

    private void dispatchCustomEvent(String eventName, JSONObject detail) {
        WebView view = webView;
        if (view == null) return;
        view.post(
            () -> {
                if (webView == null || !isTrustedPage()) return;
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

    private boolean isTrustedPage() {
        String current = webView == null ? null : webView.getUrl();
        return current != null && current.startsWith(APP_ORIGIN);
    }

    private int currentWeek(String semester) {
        try {
            String page = request(WEEK_PAGE_PREFIX + semester);
            Matcher matcher = DEFAULT_WEEK.matcher(page);
            if (matcher.find()) return Integer.parseInt(matcher.group(1));
        } catch (Exception ignored) {
            // Fall through to the week shown by the school at the verified setup date.
        }
        return 9;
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
                "window.dispatchEvent(new CustomEvent('" + eventName + "',{detail:JSON.parse(" +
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
        return request(address, "POST", body);
    }

    private String request(String address, String method, String body) throws Exception {
        String cookie = CookieManager.getInstance().getCookie(BASE_URL + "/");
        if (cookie == null || cookie.isEmpty()) {
            throw new IllegalStateException("尚未登录学校统一认证");
        }

        String currentUrl = address;
        String currentBody = body;
        for (int hop = 0; hop < 5; hop += 1) {
            URL target = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(target.getProtocol())
                || !"jxfw.gdut.edu.cn".equalsIgnoreCase(target.getHost())) {
                throw new IllegalStateException("登录已失效，请重新登录");
            }

            HttpURLConnection connection = (HttpURLConnection) target.openConnection();
            try {
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(30_000);
                connection.setRequestMethod(method);
                connection.setRequestProperty("Accept", "application/json,text/plain,*/*");
                connection.setRequestProperty("Cookie", cookie);
                connection.setRequestProperty("X-Requested-With", "XMLHttpRequest");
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
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.isEmpty()) {
                        throw new IllegalStateException("登录已失效，请重新登录");
                    }
                    URL resolved = new URL(target, location);
                    if (!"https".equalsIgnoreCase(resolved.getProtocol())
                        || !"jxfw.gdut.edu.cn".equalsIgnoreCase(resolved.getHost())) {
                        throw new IllegalStateException("登录已失效，请重新登录");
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
                    throw new IllegalStateException("教务系统返回 HTTP " + status);
                }
                if (stream == null) throw new IllegalStateException("教务系统返回空响应");

                StringBuilder output = new StringBuilder();
                try (BufferedReader reader =
                    new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    char[] buffer = new char[4096];
                    int read;
                    while ((read = reader.read(buffer)) != -1) output.append(buffer, 0, read);
                }

                String result = output.toString();
                if (status >= 400) throw new IllegalStateException("教务系统返回 HTTP " + status);
                if (result.isEmpty()) throw new IllegalStateException("教务系统返回空响应");
                if (result.contains("统一身份认证") || result.contains("login!welcome")) {
                    throw new IllegalStateException("登录已失效，请重新登录");
                }
                return result;
            } finally {
                connection.disconnect();
            }
        }
        throw new IllegalStateException("教务系统重定向次数过多");
    }

    private void dispatchLoginEvent(String eventName) {
        if (webView == null) return;
        webView.post(
            () -> {
                if (webView == null) return;
                if (!isTrustedPage()) return;
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('" + eventName + "'));",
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
                resultCode == RESULT_OK ? "gdut-login-success" : "gdut-login-cancel"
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
            String ics = pendingIcsContent;
            pendingIcsContent = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || ics == null) {
                return;
            }
            Uri target = data.getData();
            submitTask(
                executor,
                () -> {
                    try (OutputStream output = getContentResolver().openOutputStream(target)) {
                        if (output != null) {
                            output.write(ics.getBytes(StandardCharsets.UTF_8));
                            output.flush();
                        }
                    } catch (Exception ignored) {
                    }
                }
            );
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        WebView view = webView;
        if (destroyed || view == null) return;
        view.onResume();
        view.resumeTimers();
        if (WidgetDataStore.hasCompletedTaskIds(this)) {
            view.evaluateJavascript(
                "window.onNativeTasksUpdated && window.onNativeTasksUpdated();",
                null
            );
        }
        view.removeCallbacks(resumeRestoreTask);
        view.postDelayed(resumeRestoreTask, 2000L);
    }

    @Override
    protected void onPause() {
        WebView view = webView;
        if (view != null) {
            view.removeCallbacks(resumeRestoreTask);
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        if (webView != null) {
            webView.evaluateJavascript(
                "(function(){return Boolean(window.__gdutHandleBack && window.__gdutHandleBack());})()",
                value -> {
                    if (!"true".equals(value)) {
                        runOnUiThread(() -> MainActivity.super.onBackPressed());
                    }
                }
            );
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        WebView view = webView;
        if (view != null) {
            view.removeCallbacks(resumeRestoreTask);
        }
        executor.shutdownNow();
        parallelRequestExecutor.shutdownNow();
        schedulerExecutor.shutdownNow();
        if (webView != null) {
            webView.stopLoading();
            webView.setWebViewClient(null);
            webView.removeJavascriptInterface("GDUTSchedule");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
