package edu.gdut.schedule;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

public class LoginActivity extends Activity {
    static final String EXTRA_DARK_THEME = "dark_theme";
    private static final String LOGIN_URL = "https://jxfw.gdut.edu.cn/login!welcome.action";
    private static final String API_PROBE_PREFIX =
        "https://jxfw.gdut.edu.cn/xsgrkbcx!getKbRq.action?xnxqdm=";

    private WebView webView;
    private ProgressBar progressBar;
    private TextView statusText;
    private boolean darkTheme;
    private Object backInvokedCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean verifying;
    private boolean reverifyPending;
    private String verifiedOwner = "";
    private boolean authenticated;
    private final Runnable verifyPermission =
        new Runnable() {
            @Override
            public void run() {
                if (webView != null) verifyTimetableAccess(webView.getUrl());
            }
        };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        darkTheme = resolveDarkTheme();
        configureWindow();
        buildLayout();
        configureWebView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = Api33Back.register(this, this::handleBackNavigation);
        }
        if (!paused()) webView.loadUrl(LOGIN_URL);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (getIntent() == null || !getIntent().hasExtra(EXTRA_DARK_THEME)) {
            darkTheme = resolveDarkTheme();
            configureWindow();
        }
    }

    private boolean resolveDarkTheme() {
        if (getIntent() != null && getIntent().hasExtra(EXTRA_DARK_THEME)) {
            return getIntent().getBooleanExtra(EXTRA_DARK_THEME, false);
        }
        int mode = getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void configureWindow() {
        int surfaceColor = Color.parseColor(darkTheme ? "#101318" : "#F8FAFD");
        getWindow().setStatusBarColor(surfaceColor);
        getWindow().setNavigationBarColor(surfaceColor);
        getWindow().getDecorView().setBackgroundColor(surfaceColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask =
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(darkTheme ? 0 : mask, mask);
            }
            return;
        }
        int flags = darkTheme ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !darkTheme) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    private void buildLayout() {
        int surfaceColor = Color.parseColor(darkTheme ? "#101318" : "#F8FAFD");
        int primaryText = Color.parseColor(darkTheme ? "#E3E3E3" : "#1F1F1F");
        int secondaryText = Color.parseColor(darkTheme ? "#C4C7C5" : "#444746");
        int accentColor = Color.parseColor(darkTheme ? "#A8C7FA" : "#0B57D0");
        int dividerColor = Color.parseColor(darkTheme ? "#2C3039" : "#DFE3EB");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(surfaceColor);
        final int padH = dp(14);
        final int padV = dp(8);
        root.setPadding(padH, padV, padH, padV);
        root.setOnApplyWindowInsetsListener(
            (view, insets) -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    );
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    view.setPadding(
                        padH + bars.left,
                        padV + bars.top,
                        padH + bars.right,
                        padV + Math.max(bars.bottom, ime.bottom)
                    );
                    return WindowInsets.CONSUMED;
                }
                view.setPadding(
                    padH + insets.getSystemWindowInsetLeft(),
                    padV + insets.getSystemWindowInsetTop(),
                    padH + insets.getSystemWindowInsetRight(),
                    padV + insets.getSystemWindowInsetBottom()
                );
                return insets.consumeSystemWindowInsets();
            }
        );

        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);

        TextView cancel = new TextView(this);
        cancel.setText("取消");
        cancel.setTextColor(accentColor);
        cancel.setTypeface(Typeface.DEFAULT_BOLD);
        cancel.setTextSize(14);
        cancel.setPadding(dp(6), dp(12), dp(20), dp(12));
        cancel.setOnClickListener(view -> finish());
        toolbar.addView(cancel);

        LinearLayout titles = new LinearLayout(this);
        titles.setOrientation(LinearLayout.VERTICAL);
        titles.setGravity(Gravity.CENTER);
        titles.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        TextView title = new TextView(this);
        title.setText("学校统一认证");
        title.setTextColor(primaryText);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextSize(17);
        title.setGravity(Gravity.CENTER);
        titles.addView(title);

        statusText = new TextView(this);
        statusText.setText("请登录，完成后自动读取课表");
        statusText.setTextColor(secondaryText);
        statusText.setTextSize(11);
        statusText.setGravity(Gravity.CENTER);
        titles.addView(statusText);
        toolbar.addView(titles);

        TextView spacer = new TextView(this);
        spacer.setText("        ");
        toolbar.addView(spacer);
        root.addView(toolbar);

        View divider = new View(this);
        divider.setBackgroundColor(dividerColor);
        LinearLayout.LayoutParams dividerParams =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1)));
        dividerParams.topMargin = dp(4);
        root.addView(divider, dividerParams);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setIndeterminate(true);
        progressBar.setIndeterminateTintList(ColorStateList.valueOf(accentColor));
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        webView = new WebView(this);
        webView.setBackgroundColor(surfaceColor);
        LinearLayout.LayoutParams params =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1);
        params.topMargin = dp(6);
        root.addView(webView, params);
        setContentView(root);
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        String appVersion = "3.0.0";
        try {
            String pkgVer = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            if (pkgVer != null && !pkgVer.trim().isEmpty()) {
                appVersion = pkgVer.trim();
            }
        } catch (Exception ignored) {
        }
        settings.setUserAgentString(settings.getUserAgentString() + " GDUTSchedule/" + appVersion);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(
            new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme();
                    String host = uri.getHost();
                    if ("https".equalsIgnoreCase(scheme)
                        && ("jxfw.gdut.edu.cn".equalsIgnoreCase(host)
                            || "authserver.gdut.edu.cn".equalsIgnoreCase(host))) {
                        return false;
                    }
                    if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
                        return true;
                    }
                    if (!request.isForMainFrame()) {
                        return true;
                    }
                    try {
                        startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                        statusText.setText("无法打开外部链接");
                    }
                    return true;
                }

                @Override
                public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                    progressBar.setVisibility(View.VISIBLE);
                    if (!authenticated) statusText.setText("正在打开学校认证…");
                }

                @Override
                public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                    return SchoolWebPolicy.intercept(LoginActivity.this,req);
                }

                @Override
                public void onReceivedHttpError(WebView view, WebResourceRequest req, android.webkit.WebResourceResponse res) {
                    SchoolWebPolicy.record(LoginActivity.this,req,res,LOGIN_URL);
                    paused();
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    progressBar.setVisibility(View.GONE);
                    handler.removeCallbacks(verifyPermission);
                    if (paused() || url==null || !url.startsWith("https://jxfw.gdut.edu.cn/")) return;
                    view.evaluateJavascript(SchoolGuard.NOTICE_JS+"(document)", value -> {
                        if (isFinishing() || isDestroyed() || !url.equals(view.getUrl())) return;
                        SchoolGuard.report(LoginActivity.this,LOGIN_URL,200,value,null);
                        if (!paused()) handler.postDelayed(verifyPermission,900);
                    });
                }
            }
        );
    }

    private boolean paused() {
        String message=SchoolGuard.warning(this,LOGIN_URL);
        if(message==null)message=SchoolGuard.warning(this,API_PROBE_PREFIX);
        if(message==null)return false;
        handler.removeCallbacks(verifyPermission);
        reverifyPending=false;
        statusText.setText(message);
        return true;
    }

    private void verifyTimetableAccess(String url) {
        if (paused()) return;
        if (authenticated || isFinishing() || isDestroyed() || url == null) return;
        Uri parsed = Uri.parse(url);
        if (!"jxfw.gdut.edu.cn".equalsIgnoreCase(parsed.getHost())) {
            statusText.setText("请完成学校统一认证");
            return;
        }
        if (verifying) {
            reverifyPending = true;
            return;
        }

        CookieManager.getInstance().flush();
        String cookie = CookieManager.getInstance().getCookie("https://jxfw.gdut.edu.cn/");
        if (cookie == null || cookie.isEmpty()) {
            statusText.setText("请完成学校统一认证");
            return;
        }

        verifying = true;
        reverifyPending = false;
        statusText.setText("正在确认登录状态…");
        try {
            executor.execute(
                () -> {
                    boolean hasAccess = probeTimetable(cookie);
                    runOnUiThread(
                        () -> {
                            verifying = false;
                            if (isFinishing() || isDestroyed()) return;
                            if (paused()) return;
                            if (hasAccess) {
                                authenticated = true;
                                statusText.setText("认证成功，正在载入课表…");
                                setResult(RESULT_OK, new android.content.Intent().putExtra("owner",verifiedOwner));
                                finish();
                            } else if (reverifyPending && webView != null) {
                                reverifyPending = false;
                                verifyTimetableAccess(webView.getUrl());
                            } else {
                                statusText.setText("请完成学校统一认证");
                            }
                        }
                    );
                }
            );
        } catch (RejectedExecutionException ignored) {
            verifying = false;
        }
    }

    private static String defaultAcademicSemester() {
        Calendar now = Calendar.getInstance();
        int year = now.get(Calendar.YEAR);
        int month = now.get(Calendar.MONTH) + 1;
        if (month >= 8) return year + "01";
        if (month == 1) return (year - 1) + "01";
        return (year - 1) + "02";
    }

    private String probeUrl() {
        String requested = getIntent() == null ? null : getIntent().getStringExtra("semester");
        String semester =
            requested != null && requested.matches("\\d{6}")
                ? requested
                : defaultAcademicSemester();
        return API_PROBE_PREFIX + semester;
    }

    private boolean probeTimetable(String cookie) {
        verifiedOwner = "";
        String currentUrl = probeUrl();
        for (int hop = 0; hop < 5; hop += 1) {
            HttpURLConnection connection = null;
            try {
                SchoolGuard.check(this,API_PROBE_PREFIX);
                URL target = new URL(currentUrl);
                if (!"https".equalsIgnoreCase(target.getProtocol())
                    || !"jxfw.gdut.edu.cn".equalsIgnoreCase(target.getHost())) {
                    return false;
                }
                connection = (HttpURLConnection) target.openConnection();
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(15_000);
                connection.setRequestMethod("GET");
                connection.setRequestProperty("Accept", "application/json,text/plain,*/*");
                connection.setRequestProperty("Cookie", cookie);
                connection.setInstanceFollowRedirects(false);

                int status = connection.getResponseCode();
                SchoolGuard.report(this, API_PROBE_PREFIX,status,null,connection.getHeaderField("Retry-After"));
                cookie = MainActivity.mergeResponseCookies(cookie, connection);
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.isEmpty()) return false;
                    URL resolved = new URL(target, location);
                    if (!"https".equalsIgnoreCase(resolved.getProtocol())
                        || !"jxfw.gdut.edu.cn".equalsIgnoreCase(resolved.getHost())) {
                        return false;
                    }
                    currentUrl = resolved.toString();
                    continue;
                }
                if (status != 200) return false;
                if (!"jxfw.gdut.edu.cn".equalsIgnoreCase(connection.getURL().getHost())) return false;

                StringBuilder output = new StringBuilder();
                try (InputStream stream = connection.getInputStream();
                    BufferedReader reader =
                        new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    char[] buffer = new char[4096];
                    int read;
                    while ((read = reader.read(buffer)) != -1 && output.length() < 262_144) {
                        output.append(buffer, 0, read);
                    }
                }

                String result = output.toString().replace("\uFEFF", "").trim();
                SchoolGuard.report(this,API_PROBE_PREFIX,200,result,null);
                if (SchoolGuard.warning(this,API_PROBE_PREFIX)!=null) return false;
                if (result.contains("统一身份认证") || result.contains("login!welcome")) {
                    return false;
                }
                if (!result.startsWith("[[")) return false;
                try {
                    JSONArray rows=new JSONArray(result).optJSONArray(0);
                    for(int i=0;rows!=null && i<rows.length();i++){
                        org.json.JSONObject row=rows.optJSONObject(i);
                        if(row==null)continue;
                        String student=row.optString("xh","").trim();
                        if(student.matches("[0-9]{7,16}")){
                            byte[] bytes=java.security.MessageDigest.getInstance("SHA-256")
                                .digest(("gdut-academic:"+student).getBytes(StandardCharsets.UTF_8));
                            verifiedOwner=android.util.Base64.encodeToString(bytes,android.util.Base64.NO_WRAP);
                            break;
                        }
                    }
                } catch(Exception ignored) {}
                if (result.contains("\"kcmc\"")) return true;
                try {
                    JSONArray payload = new JSONArray(result);
                    return payload.optJSONArray(0) != null;
                } catch (Exception ignored) {
                    return false;
                }
            } catch (Exception ignored) {
                return false;
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        return false;
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            Api33Back.unregister(this, backInvokedCallback);
            backInvokedCallback = null;
        }
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        if (webView != null) {
            webView.stopLoading();
            webView.setWebViewClient(null);
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) parent.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void handleBackNavigation() {
        if (isFinishing() || isDestroyed()) return;
        if (webView != null && webView.canGoBack()) webView.goBack();
        else finish();
    }

    @Override
    public void onBackPressed() {
        handleBackNavigation();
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
}
