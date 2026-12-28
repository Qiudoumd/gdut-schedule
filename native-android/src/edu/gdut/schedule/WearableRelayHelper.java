package edu.gdut.schedule;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONObject;

/**
 * Standard non-ongoing notification relay for smartwatches & fitness bands
 * (including HyperOS 4 Xiaomi Interconnect -> Apple Watch, Mi Fitness, Huawei Health, HeyTap).
 *
 * Keeps notifications standard, auto-cancelable, plain-text, and freshly ID'd so
 * companion apps never filter them out as persistent island/ongoing banners.
 */
final class WearableRelayHelper {
    private static final String PREFS = "wearable_relay";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_COURSES = "courses";
    private static final String KEY_EXAMS = "exams";
    private static final String KEY_TASKS = "tasks";
    private static final String KEY_SEQ = "seq";
    private static final String CHANNEL_ID = "wearable_relay";
    private static final int ID_BASE = 90000;
    static int relayId(int primary) { return 1000000 + primary; }
    private static final int ID_SPAN = 80;

    private WearableRelayHelper() {}

    static void ensureChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "手表与手环提醒转发",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("向小米运动健康、华为/荣耀运动健康、欢太健康、三星穿戴及各类手环手表转发精简标准提醒");
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    static synchronized void clearAll(Context context) {
        if (context == null) return;
        context.getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .clear()
            .apply();
    }

    static synchronized JSONObject getConfig(Context context) {
        JSONObject out = new JSONObject();
        if (context == null) return out;
        SharedPreferences prefs =
            context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            out.put("enabled", prefs.getBoolean(KEY_ENABLED, false));
            out.put("courses", prefs.getBoolean(KEY_COURSES, true));
            out.put("exams", prefs.getBoolean(KEY_EXAMS, true));
            out.put("tasks", prefs.getBoolean(KEY_TASKS, true));
        } catch (Exception ignored) {}
        return out;
    }

    static synchronized void saveConfig(Context context, String rawJson) {
        if (context == null) return;
        try {
            JSONObject obj = rawJson == null ? new JSONObject() : new JSONObject(rawJson);
            SharedPreferences prefs =
                context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit()
                .putBoolean(KEY_ENABLED, obj.optBoolean("enabled", false))
                .putBoolean(KEY_COURSES, obj.optBoolean("courses", true))
                .putBoolean(KEY_EXAMS, obj.optBoolean("exams", true))
                .putBoolean(KEY_TASKS, obj.optBoolean("tasks", true))
                .apply();
            if (obj.optBoolean("enabled", false)) {
                ensureChannel(context.getApplicationContext());
            }
        } catch (Exception ignored) {}
    }

    static void relayIfEnabled(Context context, JSONObject event) {
        if (context == null || event == null) return;
        Context appContext = context.getApplicationContext();
        JSONObject cfg = getConfig(appContext);
        if (!cfg.optBoolean("enabled", false)) return;

        String kind = event.optString("kind", "course");
        if ("course-day".equals(kind)) return;
        if ("course".equals(kind)) {
            if (!cfg.optBoolean("courses", true)) return;
        } else if ("exam-day".equals(kind) || "exam-soon".equals(kind)) {
            if (!cfg.optBoolean("exams", true)) return;
        } else if (kind.startsWith("task-")) {
            if (!cfg.optBoolean("tasks", true)) return;
            if (event.optBoolean("silent", false)) return;
        } else {
            return;
        }

        String title;
        String body;
        if ("course".equals(kind)) {
            String startClock = extractStartClock(event.optString("timeLabel", ""));
            String room = event.optString("room", "").trim();
            String course = event.optString("course", "").trim();
            String periodLabel = event.optString("periodLabel", "").trim();
            if (course.isEmpty()) course = event.optString("title", "课程").trim();
            if (!room.isEmpty() && room.length() <= 7) {
                title = !startClock.isEmpty() ? startClock + " " + room : room;
                body = !periodLabel.isEmpty() ? course + " · " + periodLabel : course;
            } else if (!room.isEmpty()) {
                title = !startClock.isEmpty() ? startClock + " 即将上课" : "即将上课";
                body = room + " · " + course;
            } else {
                title = !startClock.isEmpty() ? startClock + " 即将上课" : "即将上课";
                body = !periodLabel.isEmpty() ? course + " · " + periodLabel : course;
            }
        } else if ("exam-day".equals(kind) || "exam-soon".equals(kind)) {
            String rawTitle = event.optString("title", "考试提醒").trim();
            title = rawTitle.startsWith("考试") ? rawTitle : "考试 · " + rawTitle;
            body = singleLine(event.optString("content", ""));
            if (body.isEmpty()) body = rawTitle;
        } else {
            title = event.optString("title", "待办 DDL").trim();
            body = singleLine(event.optString("content", ""));
            if (body.isEmpty()) body = title;
        }

        postStandardRelay(appContext, title, body, event, kind.startsWith("task-"));
    }

    static boolean hasNotificationPermission(Context context) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33
            && appContext.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager manager =
            (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.N || manager.areNotificationsEnabled();
    }

    static String sendTest(Context context) {
        if (context == null) return "error";
        Context appContext = context.getApplicationContext();
        if (!hasNotificationPermission(appContext)) return "no_permission";
        JSONObject dummy = new JSONObject();
        boolean ok = postStandardRelay(
            appContext,
            "08:30 教2-527",
            "数字图像处理 · 1-2节",
            dummy,
            false
        );
        return ok ? "ok" : "error";
    }

    static String sendTestDelayed(Context context, long delayMs) {
        if (context == null) return "error";
        final Context appContext = context.getApplicationContext();
        if (!hasNotificationPermission(appContext)) return "no_permission";
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
            () -> postStandardRelay(
                appContext,
                "08:30 教2-527",
                "数字图像处理 · 息屏测试",
                new JSONObject(),
                false
            ),
            Math.max(1000L, delayMs)
        );
        return "ok";
    }

    private static boolean postStandardRelay(
        Context context,
        String title,
        String body,
        JSONObject event,
        boolean attachTaskAction
    ) {
        try {
            ensureChannel(context);
            NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return false;

            int primary = event == null ? 0 : event.optInt("notificationId", 0);
            int notifyId = primary > 0 ? relayId(primary) : nextNotificationId(context);
            if (primary == 0) manager.cancel(notifyId);

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
            builder.setSmallIcon(R.drawable.ic_notification)
                .setColor(Color.parseColor("#0B57D0"))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(CourseReminderReceiver.appIntent(context))
                .setOngoing(false)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setLocalOnly(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true);

            if (attachTaskAction && event != null) {
                CourseReminderReceiver.attachTaskActions(builder, context, event, notifyId);
            }
            if (event != null && "course".equals(event.optString("kind", ""))) {
                CourseReminderReceiver.attachCourseDndAction(builder, context, event, notifyId);
            }

            if (primary > 0) CourseReminderReceiver.attachExpiry(builder, event);
            manager.notify(notifyId, builder.build());
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static synchronized int nextNotificationId(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int seq = prefs.getInt(KEY_SEQ, 0);
        int next = (seq + 1) % ID_SPAN;
        prefs.edit().putInt(KEY_SEQ, next).apply();
        return ID_BASE + next;
    }

    private static String extractStartClock(String timeLabel) {
        if (timeLabel == null) return "";
        String t = timeLabel.trim();
        int dash = t.indexOf('-');
        String head = dash > 0 ? t.substring(0, dash).trim() : t;
        return head.matches("\\d{1,2}:\\d{2}") ? head : "";
    }

    private static String singleLine(String raw) {
        if (raw == null) return "";
        return raw.replace("\r\n", "\n")
            .replace('\n', ' ')
            .replaceAll("\\s{2,}", " ")
            .trim();
    }
}
