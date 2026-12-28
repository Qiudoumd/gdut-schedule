package edu.gdut.schedule;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Zero-backend in-app update checker & verified APK downloader.
 *
 * Strategy:
 * - Queries multiple realtime proxies, CDN mirrors, and GitHub Releases API concurrently.
 * - Picks the highest valid version so stale CDN edge caches never hide a new release.
 * - Disables HTTP caches and uses short per-source timeouts so dead mirrors never stall checks.
 *
 * Security:
 * - HTTPS-only URLs for both metadata and APK downloads.
 * - Mandatory SHA-256 verification whenever expectedSha256 is provided.
 * - Serves APK via read-only single-file UpdateApkProvider.
 */
final class AppUpdateHelper {
    private static final String REPO_RELEASES_PAGE =
        "https://github.com/Qiudoumd/gdut-schedule/releases/latest";
    private static final String[] VERSION_JSON_SOURCES = {
        "https://gh-proxy.com/https://raw.githubusercontent.com/Qiudoumd/gdut-schedule/main/version.json",
        "https://ghfast.top/https://raw.githubusercontent.com/Qiudoumd/gdut-schedule/main/version.json",
        "https://cdn.jsdelivr.net/gh/Qiudoumd/gdut-schedule@main/version.json",
        "https://fastly.jsdelivr.net/gh/Qiudoumd/gdut-schedule@main/version.json",
        "https://gcore.jsdelivr.net/gh/Qiudoumd/gdut-schedule@main/version.json",
    };
    private static final String[] VERSION_JSON_IDS = {
        "ghproxy",
        "ghfast",
        "jsdelivr",
        "fastly",
        "gcore",
    };
    private static final String[] VERSION_JSON_LABELS = {
        "gh-proxy 加速",
        "ghfast 加速",
        "jsDelivr CDN",
        "Fastly CDN",
        "Gcore CDN",
    };
    private static final String[] VERSION_JSON_KINDS = {
        "实时",
        "实时",
        "CDN",
        "CDN",
        "CDN",
    };
    private static final boolean[] VERSION_JSON_REALTIME = {
        true,
        true,
        false,
        false,
        false,
    };
    private static final boolean[] VERSION_JSON_DOWNLOADABLE = {
        true,
        true,
        false,
        false,
        false,
    };
    private static final String GITHUB_CHANNEL_ID = "github";
    private static final String GITHUB_CHANNEL_LABEL = "GitHub Releases";
    private static final String GITHUB_LATEST_API =
        "https://api.github.com/repos/Qiudoumd/gdut-schedule/releases/latest";
    private static final String[] DOWNLOAD_MIRROR_PREFIXES = {
        "https://gh-proxy.com/",
        "https://ghfast.top/",
    };
    private static final long MAX_APK_BYTES = 80L * 1024L * 1024L;
    private static final int MAX_JSON_BYTES = 512 * 1024;
    private static final String UPDATE_CHANNEL_ID = "gdut_app_update";
    private static final int UPDATE_NOTIFICATION_ID = 4109;
    static final String EXTRA_INSTALL_PENDING_UPDATE = "edu.gdut.schedule.INSTALL_PENDING_UPDATE";
    static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newSingleThreadExecutor();

    interface ProgressListener {
        void onProgress(int percent, long downloadedBytes, long totalBytes, String statusText);
    }

    interface ProbeListener {
        void onProbe(JSONObject probeEvent);
    }

    private AppUpdateHelper() {}

    private static final class CheckCandidate {
        final String channelId;
        final JSONObject result;
        final JSONObject probe;
        final boolean realtime;
        final boolean fromManifest;
        final boolean downloadable;
        final long elapsedMs;

        CheckCandidate(
            String channelId,
            JSONObject result,
            JSONObject probe,
            boolean realtime,
            boolean fromManifest,
            boolean downloadable,
            long elapsedMs
        ) {
            this.channelId = channelId;
            this.result = result;
            this.probe = probe;
            this.realtime = realtime;
            this.fromManifest = fromManifest;
            this.downloadable = downloadable;
            this.elapsedMs = elapsedMs;
        }
    }

    private static String shortProbeError(Exception e) {
        if (e == null) return "连接失败";
        String name = e.getClass().getSimpleName();
        String msg = e.getMessage() == null ? "" : e.getMessage();
        if (name.contains("Timeout") || msg.toLowerCase(Locale.ROOT).contains("timed out")) {
            return "连接超时";
        }
        if (msg.startsWith("HTTP ")) {
            return msg;
        }
        if (msg.toLowerCase(Locale.ROOT).contains("reset") || msg.toLowerCase(Locale.ROOT).contains("closed")) {
            return "连接重置";
        }
        if (name.contains("UnknownHost")) {
            return "DNS 不可达";
        }
        return "无法连接";
    }

    private static JSONObject makeProbeJson(
        String id,
        String label,
        String kind,
        boolean downloadable,
        boolean ok,
        long versionCode,
        String versionName,
        long elapsedMs,
        String error
    ) {
        JSONObject p = new JSONObject();
        try {
            p.put("channelId", id);
            p.put("label", label);
            p.put("kind", kind);
            p.put("downloadable", downloadable);
            p.put("ok", ok);
            p.put("versionCode", versionCode);
            p.put("versionName", versionName == null ? "" : versionName);
            p.put("elapsedMs", Math.max(0L, elapsedMs));
            p.put("error", error == null ? "" : error);
        } catch (Exception ignored) {}
        return p;
    }

    private static JSONObject buildDownloadRoutes(JSONArray downloadUrls) {
        JSONObject routes = new JSONObject();
        if (downloadUrls == null) return routes;
        String directGithub = "";
        for (int i = 0; i < downloadUrls.length(); i++) {
            String u = downloadUrls.optString(i, "").trim();
            if (u.startsWith("https://github.com/")) {
                directGithub = u;
                break;
            }
            if (u.startsWith("https://gh-proxy.com/https://github.com/")) {
                directGithub = u.substring("https://gh-proxy.com/".length());
                break;
            }
            if (u.startsWith("https://ghfast.top/https://github.com/")) {
                directGithub = u.substring("https://ghfast.top/".length());
                break;
            }
        }
        if (!directGithub.isEmpty()) {
            try {
                routes.put("ghproxy", "https://gh-proxy.com/" + directGithub);
                routes.put("ghfast", "https://ghfast.top/" + directGithub);
                routes.put("github", directGithub);
            } catch (Exception ignored) {}
        }
        return routes;
    }

    private static boolean isCandidateBetter(CheckCandidate next, CheckCandidate best) {
        if (best == null) return true;
        long nextCode = next.result.optLong("latestVersionCode", 0L);
        long bestCode = best.result.optLong("latestVersionCode", 0L);
        String nextName = next.result.optString("latestVersionName", "");
        String bestName = best.result.optString("latestVersionName", "");

        if (nextCode > 0L && bestCode > 0L && nextCode != bestCode) {
            return nextCode > bestCode;
        }
        int semCmp = compareSemver(nextName, bestName);
        if (semCmp != 0) {
            return semCmp > 0;
        }
        // Same version: prefer version.json manifest (has structured notes + mirrors + sha256)
        if (next.fromManifest != best.fromManifest) {
            return next.fromManifest;
        }
        return next.realtime && !best.realtime;
    }

    static JSONObject checkForUpdate(Context context) {
        return checkForUpdate(context, null);
    }

    static JSONObject checkForUpdate(Context context, ProbeListener probeListener) {
        JSONObject out = new JSONObject();
        long currentCode = currentVersionCode(context);
        String currentName = currentVersionName(context);
        try {
            out.put("currentVersionCode", currentCode);
            out.put("currentVersionName", currentName);
            out.put("releaseUrl", REPO_RELEASES_PAGE);
        } catch (Exception ignored) {}

        final int totalSources = VERSION_JSON_SOURCES.length + 1;
        ExecutorService pool = Executors.newFixedThreadPool(totalSources);
        CompletionService<CheckCandidate> completion = new ExecutorCompletionService<>(pool);
        List<Future<CheckCandidate>> futures = new ArrayList<>(totalSources);
        final long cacheBust = System.currentTimeMillis() / 1000L;
        final java.util.Map<String, JSONObject> probeMap = new java.util.concurrent.ConcurrentHashMap<>();

        for (int i = 0; i < VERSION_JSON_SOURCES.length; i++) {
            final String channelId = VERSION_JSON_IDS[i];
            final String baseUrl = VERSION_JSON_SOURCES[i];
            final String label = VERSION_JSON_LABELS[i];
            final String kind = VERSION_JSON_KINDS[i];
            final boolean isRealtime = VERSION_JSON_REALTIME[i];
            final boolean downloadable = VERSION_JSON_DOWNLOADABLE[i];
            final String requestUrl = isRealtime ? (baseUrl + "?_t=" + cacheBust) : baseUrl;
            futures.add(
                completion.submit(
                    (Callable<CheckCandidate>) () -> {
                        long t0 = System.currentTimeMillis();
                        try {
                            String body = fetchHttpsText(requestUrl, 5_500, 6_500);
                            long elapsed = System.currentTimeMillis() - t0;
                            JSONObject json = new JSONObject(body);
                            JSONObject parsed = buildResultFromVersionJson(json, label, currentCode, currentName);
                            JSONObject probe = makeProbeJson(
                                channelId,
                                label,
                                kind,
                                downloadable,
                                true,
                                parsed.optLong("latestVersionCode", 0L),
                                parsed.optString("latestVersionName", ""),
                                elapsed,
                                ""
                            );
                            probeMap.put(channelId, probe);
                            if (probeListener != null) probeListener.onProbe(probe);
                            return new CheckCandidate(channelId, parsed, probe, isRealtime, true, downloadable, elapsed);
                        } catch (Exception e) {
                            long elapsed = System.currentTimeMillis() - t0;
                            JSONObject probe = makeProbeJson(
                                channelId,
                                label,
                                kind,
                                downloadable,
                                false,
                                0L,
                                "",
                                elapsed,
                                shortProbeError(e)
                            );
                            probeMap.put(channelId, probe);
                            if (probeListener != null) probeListener.onProbe(probe);
                            return new CheckCandidate(channelId, null, probe, isRealtime, true, downloadable, elapsed);
                        }
                    }
                )
            );
        }

        futures.add(
            completion.submit(
                (Callable<CheckCandidate>) () -> {
                    long t0 = System.currentTimeMillis();
                    try {
                        String body = fetchHttpsText(GITHUB_LATEST_API, 6_000, 7_000);
                        long elapsed = System.currentTimeMillis() - t0;
                        JSONObject release = new JSONObject(body);
                        JSONObject parsed = buildResultFromGithubRelease(release, currentCode, currentName);
                        JSONObject probe = makeProbeJson(
                            GITHUB_CHANNEL_ID,
                            GITHUB_CHANNEL_LABEL,
                            "官方",
                            true,
                            true,
                            parsed.optLong("latestVersionCode", 0L),
                            parsed.optString("latestVersionName", ""),
                            elapsed,
                            ""
                        );
                        probeMap.put(GITHUB_CHANNEL_ID, probe);
                        if (probeListener != null) probeListener.onProbe(probe);
                        return new CheckCandidate(GITHUB_CHANNEL_ID, parsed, probe, true, false, true, elapsed);
                    } catch (Exception e) {
                        long elapsed = System.currentTimeMillis() - t0;
                        JSONObject probe = makeProbeJson(
                            GITHUB_CHANNEL_ID,
                            GITHUB_CHANNEL_LABEL,
                            "官方",
                            true,
                            false,
                            0L,
                            "",
                            elapsed,
                            shortProbeError(e)
                        );
                        probeMap.put(GITHUB_CHANNEL_ID, probe);
                        if (probeListener != null) probeListener.onProbe(probe);
                        return new CheckCandidate(GITHUB_CHANNEL_ID, null, probe, true, false, true, elapsed);
                    }
                }
            )
        );

        CheckCandidate best = null;
        CheckCandidate fastestDownload = null;
        boolean gotRealtimeOk = false;
        long hardDeadline = System.currentTimeMillis() + 8_500L;
        long realtimeGraceDeadline = 0L;

        try {
            for (int received = 0; received < totalSources; received++) {
                long now = System.currentTimeMillis();
                long deadline = hardDeadline;
                if (best != null && !gotRealtimeOk && realtimeGraceDeadline > 0L) {
                    deadline = Math.min(hardDeadline, realtimeGraceDeadline);
                } else if (best != null && gotRealtimeOk) {
                    deadline = Math.min(hardDeadline, now + 900L);
                }
                long waitMs = deadline - now;
                if (waitMs <= 0L) break;

                Future<CheckCandidate> done = completion.poll(waitMs, TimeUnit.MILLISECONDS);
                if (done == null) break;
                try {
                    CheckCandidate candidate = done.get();
                    if (candidate != null && candidate.result != null) {
                        if (isCandidateBetter(candidate, best)) {
                            best = candidate;
                        }
                        if (candidate.realtime) {
                            gotRealtimeOk = true;
                        }
                        if (candidate.downloadable && (fastestDownload == null || candidate.elapsedMs < fastestDownload.elapsedMs)) {
                            fastestDownload = candidate;
                        }
                        if (best != null && realtimeGraceDeadline == 0L) {
                            realtimeGraceDeadline = System.currentTimeMillis() + 3_500L;
                        }
                    }
                } catch (Exception ignored) {}
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } finally {
            for (Future<CheckCandidate> f : futures) {
                f.cancel(true);
            }
            pool.shutdownNow();
        }

        JSONArray orderedProbes = new JSONArray();
        for (int i = 0; i < VERSION_JSON_IDS.length; i++) {
            JSONObject p = probeMap.get(VERSION_JSON_IDS[i]);
            if (p == null) {
                p = makeProbeJson(
                    VERSION_JSON_IDS[i],
                    VERSION_JSON_LABELS[i],
                    VERSION_JSON_KINDS[i],
                    VERSION_JSON_DOWNLOADABLE[i],
                    false,
                    0L,
                    "",
                    0L,
                    "连接超时"
                );
            }
            orderedProbes.put(p);
        }
        JSONObject ghProbe = probeMap.get(GITHUB_CHANNEL_ID);
        if (ghProbe == null) {
            ghProbe = makeProbeJson(GITHUB_CHANNEL_ID, GITHUB_CHANNEL_LABEL, "官方", true, false, 0L, "", 0L, "连接超时");
        }
        orderedProbes.put(ghProbe);

        if (best != null) {
            try {
                best.result.put("winnerChannelId", best.channelId);
                best.result.put("probes", orderedProbes);
                JSONObject routes = buildDownloadRoutes(best.result.optJSONArray("downloadUrls"));
                best.result.put("downloadRoutes", routes);
                String recChannel = fastestDownload != null
                    ? fastestDownload.channelId
                    : "";
                best.result.put("recommendedDownloadChannel", recChannel);
                // Reorder downloadUrls so recommended channel comes first
                String primaryUrl = routes.optString(recChannel, "");
                if (!primaryUrl.isEmpty()) {
                    JSONArray reordered = new JSONArray();
                    List<String> seen = new ArrayList<>();
                    reordered.put(primaryUrl);
                    seen.add(primaryUrl);
                    JSONArray orig = best.result.optJSONArray("downloadUrls");
                    if (orig != null) {
                        for (int i = 0; i < orig.length(); i++) {
                            String u = orig.optString(i, "").trim();
                            if (!u.isEmpty() && !seen.contains(u)) {
                                seen.add(u);
                                reordered.put(u);
                            }
                        }
                    }
                    best.result.put("downloadUrls", reordered);
                }
            } catch (Exception ignored) {}
            return best.result;
        }

        try {
            out.put("ok", false);
            out.put("hasUpdate", false);
            out.put("probes", orderedProbes);
            out.put(
                "error",
                "检查更新超时或网络不可用，可稍后重试或用浏览器打开 GitHub Release 页面。"
            );
        } catch (Exception ignored) {}
        return out;
    }

    private static JSONObject buildResultFromVersionJson(
        JSONObject json,
        String sourceLabel,
        long currentCode,
        String currentName
    ) throws Exception {
        long latestCode = json.optLong("versionCode", 0L);
        String latestName = cleanVersionTag(json.optString("versionName", ""));
        if (latestName.isEmpty()) {
            throw new IllegalStateException("version.json 缺少 versionName");
        }
        String releaseTitle = json.optString("releaseTitle", "广工课表 v" + latestName).trim();
        String releaseUrl = json.optString("releaseUrl", REPO_RELEASES_PAGE).trim();
        if (!releaseUrl.startsWith("https://")) releaseUrl = REPO_RELEASES_PAGE;
        String sha256 = normalizeSha256(json.optString("sha256", ""));
        long sizeBytes = Math.max(0L, json.optLong("sizeBytes", 0L));

        JSONArray downloadUrls = new JSONArray();
        List<String> seenUrls = new ArrayList<>();
        JSONArray rawUrls = json.optJSONArray("downloadUrls");
        String rawGithubDirect = "";
        if (rawUrls != null) {
            for (int i = 0; i < rawUrls.length(); i++) {
                String u = rawUrls.optString(i, "").trim();
                if (u.startsWith("https://github.com/")) {
                    rawGithubDirect = u;
                    break;
                }
            }
            if (!rawGithubDirect.isEmpty()) {
                for (String prefix : DOWNLOAD_MIRROR_PREFIXES) {
                    String mirrored = prefix + rawGithubDirect;
                    if (!seenUrls.contains(mirrored)) {
                        seenUrls.add(mirrored);
                        downloadUrls.put(mirrored);
                    }
                }
            }
            for (int i = 0; i < rawUrls.length(); i++) {
                String u = rawUrls.optString(i, "").trim();
                if (u.startsWith("https://") && !seenUrls.contains(u)) {
                    seenUrls.add(u);
                    downloadUrls.put(u);
                }
            }
        }

        JSONArray notes = new JSONArray();
        JSONArray rawNotes = json.optJSONArray("notes");
        if (rawNotes != null) {
            for (int i = 0; i < rawNotes.length(); i++) {
                String line = rawNotes.optString(i, "").trim();
                if (!line.isEmpty()) notes.put(line);
            }
        }

        boolean hasUpdate = isNewerVersion(currentCode, currentName, latestCode, latestName);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("hasUpdate", hasUpdate);
        out.put("source", sourceLabel);
        out.put("currentVersionCode", currentCode);
        out.put("currentVersionName", currentName);
        out.put("latestVersionCode", latestCode);
        out.put("latestVersionName", latestName);
        out.put("releaseTitle", releaseTitle);
        out.put("releaseUrl", releaseUrl);
        out.put("sha256", sha256);
        out.put("sizeBytes", sizeBytes);
        out.put("downloadUrls", downloadUrls);
        out.put("notes", notes);
        return out;
    }

    private static JSONObject buildResultFromGithubRelease(
        JSONObject release,
        long currentCode,
        String currentName
    ) throws Exception {
        String tag = cleanVersionTag(release.optString("tag_name", ""));
        if (tag.isEmpty()) {
            throw new IllegalStateException("GitHub Release 缺少 tag_name");
        }
        String releaseTitle = release.optString("name", "广工课表 v" + tag).trim();
        String releaseUrl = release.optString("html_url", REPO_RELEASES_PAGE).trim();
        if (!releaseUrl.startsWith("https://")) releaseUrl = REPO_RELEASES_PAGE;

        String apkUrl = "";
        long sizeBytes = 0L;
        String sha256 = "";
        JSONArray assets = release.optJSONArray("assets");
        if (assets != null) {
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) continue;
                String name = asset.optString("name", "").toLowerCase(Locale.ROOT);
                String url = asset.optString("browser_download_url", "").trim();
                if (name.endsWith(".apk") && url.startsWith("https://")) {
                    apkUrl = url;
                    sizeBytes = Math.max(0L, asset.optLong("size", 0L));
                    sha256 = normalizeSha256(asset.optString("digest", ""));
                    break;
                }
            }
        }

        JSONArray downloadUrls = new JSONArray();
        if (!apkUrl.isEmpty()) {
            for (String prefix : DOWNLOAD_MIRROR_PREFIXES) {
                downloadUrls.put(prefix + apkUrl);
            }
            downloadUrls.put(apkUrl);
        }

        JSONArray notes = parseMarkdownNotes(release.optString("body", ""));
        boolean hasUpdate = isNewerVersion(currentCode, currentName, 0L, tag);

        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("hasUpdate", hasUpdate);
        out.put("source", "GitHub Releases");
        out.put("currentVersionCode", currentCode);
        out.put("currentVersionName", currentName);
        out.put("latestVersionCode", 0L);
        out.put("latestVersionName", tag);
        out.put("releaseTitle", releaseTitle);
        out.put("releaseUrl", releaseUrl);
        out.put("sha256", sha256);
        out.put("sizeBytes", sizeBytes);
        out.put("downloadUrls", downloadUrls);
        out.put("notes", notes);
        return out;
    }

    static JSONObject downloadAndVerifyApk(
        Context context,
        List<String> urls,
        String expectedSha256,
        AtomicBoolean cancelled,
        ProgressListener listener
    ) {
        JSONObject out = new JSONObject();
        if (urls == null || urls.isEmpty()) {
            try {
                out.put("ok", false);
                out.put("error", "未找到可用的 APK 下载地址，请使用浏览器打开 Release 页面下载。");
            } catch (Exception ignored) {}
            return out;
        }

        File targetFile = UpdateApkProvider.apkFile(context);
        File parent = targetFile.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }
        File partFile = new File(parent, UpdateApkProvider.APK_PATH_SEGMENT + ".part");
        String expected = normalizeSha256(expectedSha256);

        Exception lastError = null;
        for (int idx = 0; idx < urls.size(); idx++) {
            if (cancelled != null && cancelled.get()) {
                safeDelete(partFile);
                try {
                    out.put("ok", false);
                    out.put("cancelled", true);
                    out.put("error", "已取消下载");
                } catch (Exception ignored) {}
                return out;
            }
            String url = urls.get(idx);
            if (url == null || !url.startsWith("https://")) continue;
            String channelLabel = idx == 0 && urls.size() > 1 ? "国内加速通道" : "GitHub 通道";
            if (listener != null) {
                listener.onProgress(0, 0L, 0L, "正在连接" + channelLabel + "…");
            }
            safeDelete(partFile);
            try {
                String actualSha256 = downloadSingleUrl(
                    url,
                    partFile,
                    channelLabel,
                    cancelled,
                    listener
                );
                if (cancelled != null && cancelled.get()) {
                    safeDelete(partFile);
                    out.put("ok", false);
                    out.put("cancelled", true);
                    out.put("error", "已取消下载");
                    return out;
                }
                if (!expected.isEmpty() && !expected.equalsIgnoreCase(actualSha256)) {
                    safeDelete(partFile);
                    throw new SecurityException("安装包 SHA-256 校验未通过，已自动丢弃");
                }
                safeDelete(targetFile);
                if (!partFile.renameTo(targetFile)) {
                    throw new IllegalStateException("无法保存更新安装包");
                }
                if (listener != null) {
                    long len = targetFile.length();
                    listener.onProgress(
                        100,
                        len,
                        len,
                        expected.isEmpty() ? "下载完成，正在准备安装…" : "SHA-256 校验通过，正在准备安装…"
                    );
                }
                out.put("ok", true);
                out.put("sha256", actualSha256);
                out.put("sha256Verified", !expected.isEmpty());
                out.put("sizeBytes", targetFile.length());
                return out;
            } catch (Exception e) {
                safeDelete(partFile);
                lastError = e;
            }
        }

        try {
            out.put("ok", false);
            out.put(
                "error",
                lastError != null && lastError.getMessage() != null
                    ? "下载失败：" + lastError.getMessage()
                    : "下载失败，建议改用浏览器打开 Release 页面下载。"
            );
        } catch (Exception ignored) {}
        return out;
    }

    static String launchInstaller(Activity activity) {
        if (activity == null) return "error";
        File apk = UpdateApkProvider.apkFile(activity);
        if (!apk.isFile()) return "missing_file";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!activity.getPackageManager().canRequestPackageInstalls()) {
                try {
                    Intent perm = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())
                    );
                    activity.startActivity(perm);
                    return "need_install_permission";
                } catch (Exception ignored) {
                    return "error";
                }
            }
        }

        try {
            Uri uri = UpdateApkProvider.apkUri(activity);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            return "launched";
        } catch (Exception ignored) {
            return "error";
        }
    }

    static void showDownloadNotification(Context context, int percent, String statusText) {
        if (context == null) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            ensureUpdateChannel(nm);

            Intent openApp = new Intent(context, MainActivity.class);
            openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(context, UPDATE_NOTIFICATION_ID, openApp, piFlags);

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, UPDATE_CHANNEL_ID)
                : new Notification.Builder(context);

            int clamped = Math.max(0, Math.min(100, percent));
            String title = clamped > 0 && clamped < 100
                ? "正在下载更新 (" + clamped + "%)"
                : "正在下载更新";
            String body = (statusText != null && !statusText.isEmpty())
                ? statusText
                : "广工课表正在后台下载新版本";

            builder
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setAutoCancel(false)
                .setProgress(100, clamped, clamped <= 0)
                .setContentIntent(pi);

            nm.notify(UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {}
    }

    static void showReadyToInstallNotification(Context context) {
        if (context == null) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            ensureUpdateChannel(nm);

            Intent tapIntent = new Intent(context, MainActivity.class);
            tapIntent.putExtra(EXTRA_INSTALL_PENDING_UPDATE, true);
            tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(context, UPDATE_NOTIFICATION_ID + 1, tapIntent, piFlags);

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, UPDATE_CHANNEL_ID)
                : new Notification.Builder(context);

            builder
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle("更新已下载完成")
                .setContentText("校验通过，点击立即安装新版本")
                .setOngoing(false)
                .setAutoCancel(true)
                .setContentIntent(pi);

            nm.notify(UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {}
    }

    static void cancelDownloadNotification(Context context) {
        if (context == null) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(UPDATE_NOTIFICATION_ID);
            }
        } catch (Exception ignored) {}
    }

    private static void ensureUpdateChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel existing = nm.getNotificationChannel(UPDATE_CHANNEL_ID);
        if (existing != null) return;
        NotificationChannel channel = new NotificationChannel(
            UPDATE_CHANNEL_ID,
            "应用更新下载",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("显示广工课表后台下载更新进度");
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private static String downloadSingleUrl(
        String startUrl,
        File destFile,
        String channelLabel,
        AtomicBoolean cancelled,
        ProgressListener listener
    ) throws Exception {
        String currentUrl = startUrl;
        HttpURLConnection conn = null;
        try {
            for (int hop = 0; hop < 6; hop++) {
                if (!currentUrl.startsWith("https://")) {
                    throw new SecurityException("仅支持 HTTPS 下载地址");
                }
                conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                conn.setConnectTimeout(12_000);
                conn.setReadTimeout(20_000);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("User-Agent", "GDUT-Schedule-Android");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String next = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (next == null || next.trim().isEmpty()) {
                        throw new IllegalStateException("下载重定向无效");
                    }
                    currentUrl = new URL(new URL(currentUrl), next).toString();
                    continue;
                }
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("HTTP " + code);
                }
                break;
            }
            if (conn == null) {
                throw new IllegalStateException("重定向次数过多");
            }

            long total = conn.getContentLengthLong();
            if (total > MAX_APK_BYTES) {
                throw new IllegalStateException("安装包体积异常");
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16 * 1024];
            long downloaded = 0L;
            long lastNotify = 0L;
            boolean checkedMagic = false;

            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(destFile)
            ) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    if (cancelled != null && cancelled.get()) {
                        return "";
                    }
                    if (!checkedMagic) {
                        checkedMagic = true;
                        if (read < 2 || buf[0] != 'P' || buf[1] != 'K') {
                            throw new IllegalStateException("下载内容不是有效的 APK 安装包");
                        }
                    }
                    downloaded += read;
                    if (downloaded > MAX_APK_BYTES) {
                        throw new IllegalStateException("安装包体积超出限制");
                    }
                    digest.update(buf, 0, read);
                    out.write(buf, 0, read);
                    long now = System.currentTimeMillis();
                    if (listener != null && (now - lastNotify >= 160L || (total > 0 && downloaded >= total))) {
                        lastNotify = now;
                        int pct = total > 0 ? (int) Math.min(99L, (downloaded * 100L) / total) : 0;
                        listener.onProgress(pct, downloaded, total, "正在通过" + channelLabel + "下载…");
                    }
                }
            }
            if (downloaded < 4096L) {
                throw new IllegalStateException("安装包文件不完整");
            }
            return toHexUpper(digest.digest());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String fetchHttpsText(String startUrl, int connectMs, int readMs) throws Exception {
        String currentUrl = startUrl;
        for (int hop = 0; hop < 4; hop++) {
            if (!currentUrl.startsWith("https://")) {
                throw new SecurityException("仅支持 HTTPS");
            }
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            try {
                conn.setConnectTimeout(connectMs);
                conn.setReadTimeout(readMs);
                conn.setUseCaches(false);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0");
                conn.setRequestProperty("Pragma", "no-cache");
                conn.setRequestProperty("User-Agent", "GDUT-Schedule-Android");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String next = conn.getHeaderField("Location");
                    if (next == null || next.trim().isEmpty()) {
                        throw new IllegalStateException("重定向无效");
                    }
                    currentUrl = new URL(new URL(currentUrl), next).toString();
                    continue;
                }
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("HTTP " + code);
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int total = 0;
                try (InputStream in = conn.getInputStream()) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > MAX_JSON_BYTES) {
                            throw new IllegalStateException("响应体过大");
                        }
                        baos.write(buf, 0, n);
                    }
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            } finally {
                conn.disconnect();
            }
        }
        throw new IllegalStateException("重定向过多");
    }

    static boolean isNewerVersion(
        long currentCode,
        String currentName,
        long remoteCode,
        String remoteName
    ) {
        if (remoteCode > 0L && currentCode > 0L && remoteCode != currentCode) {
            return remoteCode > currentCode;
        }
        return compareSemver(remoteName, currentName) > 0;
    }

    private static int compareSemver(String aRaw, String bRaw) {
        String a = cleanVersionTag(aRaw);
        String b = cleanVersionTag(bRaw);
        int[] aParts = parseNumericParts(a);
        int[] bParts = parseNumericParts(b);
        for (int i = 0; i < 4; i++) {
            if (aParts[i] != bParts[i]) {
                return Integer.compare(aParts[i], bParts[i]);
            }
        }
        boolean aPre = a.toLowerCase(Locale.ROOT).contains("beta")
            || a.toLowerCase(Locale.ROOT).contains("alpha")
            || a.toLowerCase(Locale.ROOT).contains("rc");
        boolean bPre = b.toLowerCase(Locale.ROOT).contains("beta")
            || b.toLowerCase(Locale.ROOT).contains("alpha")
            || b.toLowerCase(Locale.ROOT).contains("rc");
        if (aPre && !bPre) return -1;
        if (!aPre && bPre) return 1;
        return a.compareToIgnoreCase(b);
    }

    private static int[] parseNumericParts(String ver) {
        int[] out = new int[] { 0, 0, 0, 0 };
        if (ver == null) return out;
        String numeric = ver.replaceAll("[^0-9.].*$", "");
        String[] parts = numeric.split("\\.");
        for (int i = 0; i < Math.min(4, parts.length); i++) {
            try {
                out[i] = Integer.parseInt(parts[i]);
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static String cleanVersionTag(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.startsWith("v") || t.startsWith("V")) {
            t = t.substring(1).trim();
        }
        return t;
    }

    private static String normalizeSha256(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.toLowerCase(Locale.ROOT).startsWith("sha256:")) {
            t = t.substring(7).trim();
        }
        t = t.toUpperCase(Locale.ROOT);
        return t.matches("[0-9A-F]{64}") ? t : "";
    }

    private static JSONArray parseMarkdownNotes(String body) {
        JSONArray notes = new JSONArray();
        if (body == null || body.trim().isEmpty()) return notes;
        String[] lines = body.replace("\r\n", "\n").split("\n");
        for (String line : lines) {
            String t = line.trim();
            if (t.startsWith("- ") || t.startsWith("* ")) {
                String clean = t.substring(2).replace("**", "").replace("`", "").trim();
                if (!clean.isEmpty() && !clean.toLowerCase(Locale.ROOT).startsWith("sha-256")) {
                    notes.put(clean);
                    if (notes.length() >= 8) break;
                }
            }
        }
        return notes;
    }

    private static long currentVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private static String currentVersionName(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return info.versionName == null ? "" : info.versionName;
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String toHexUpper(byte[] bytes) {
        char[] hex = "0123456789ABCDEF".toCharArray();
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = hex[v >>> 4];
            out[i * 2 + 1] = hex[v & 0x0F];
        }
        return new String(out);
    }

    private static void safeDelete(File file) {
        if (file != null && file.exists()) {
            try {
                file.delete();
            } catch (Exception ignored) {}
        }
    }
}
