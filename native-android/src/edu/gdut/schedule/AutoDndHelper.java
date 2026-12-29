package edu.gdut.schedule;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Automatic Do-Not-Disturb scheduler during classes / exams.
 *
 * Preserves the user's pre-existing DND state: if DND was already active before
 * class starts, it will NOT turn off DND when class ends.
 */
final class AutoDndHelper {
    private static final String PREFS = "auto_dnd";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_INCLUDE_EXAMS = "include_exams";
    private static final String KEY_LEAD_MINUTES = "lead_minutes";
    private static final String KEY_WINDOWS = "windows";
    private static final String KEY_ACTIVE_BY_APP = "active_by_app";
    private static final String KEY_PREV_FILTER = "previous_filter";
    private static final String KEY_SCHEDULED_COUNT = "scheduled_count";
    private static final String KEY_ONE_CLASS_UNTIL = "one_class_until";

    static final String ACTION_DND_ON = "edu.gdut.schedule.AUTO_DND_ON";
    static final String ACTION_DND_OFF = "edu.gdut.schedule.AUTO_DND_OFF";
    static final String ACTION_DND_ONE_CLASS = "edu.gdut.schedule.AUTO_DND_ONE_CLASS";
    static final String EXTRA_END_AT = "dnd_end_at";
    private static final int REQUEST_BASE = 47000;
    private static final int REQUEST_ONE_CLASS_OFF = 47999;
    // Keep the alarm count bounded. Refill halfway through even if midnight jobs are delayed.
    private static final int MAX_WINDOWS = 60;
    private static final String KEY_REFILL_AT = "dnd_refill_at";
    private static final int MAX_STORED_WINDOWS = 600;

    private AutoDndHelper() {}

    static boolean isGranted(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        try {
            NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm != null && nm.isNotificationPolicyAccessGranted();
        } catch (Exception ignored) {
            return false;
        }
    }

    static boolean openSettings(Context context) {
        if (context == null) return false;
        String[] actions = new String[] {
            Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS,
            Settings.ACTION_SOUND_SETTINGS,
        };
        for (String action : actions) {
            try {
                Intent intent = new Intent(action);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                return true;
            } catch (Exception ignored) {}
        }
        try {
            Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            details.setData(android.net.Uri.parse("package:" + context.getPackageName()));
            details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(details);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    static synchronized JSONObject getStatus(Context context) {
        JSONObject out = new JSONObject();
        if (context == null) return out;
        Context appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            out.put("granted", isGranted(appContext));
            out.put("enabled", prefs.getBoolean(KEY_ENABLED, false));
            out.put("includeExams", prefs.getBoolean(KEY_INCLUDE_EXAMS, true));
            out.put("leadMinutes", prefs.getInt(KEY_LEAD_MINUTES, 1));
        } catch (Exception ignored) {}
        return out;
    }

    static synchronized void saveConfig(Context context, String rawJson) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        try {
            JSONObject obj = rawJson == null ? new JSONObject() : new JSONObject(rawJson);
            boolean enabled = obj.optBoolean("enabled", false);
            boolean includeExams = obj.optBoolean("includeExams", true);
            int lead = obj.optInt("leadMinutes", 1) >= 5 ? 5 : 1;
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putBoolean(KEY_INCLUDE_EXAMS, includeExams)
                .putInt(KEY_LEAD_MINUTES, lead)
                .apply();
            if (!enabled && !isSingleClassActive(prefs)) {
                restoreIfManaged(appContext, prefs);
            }
            reschedule(appContext);
        } catch (Exception ignored) {}
    }

    static synchronized void replaceWindows(Context context, String rawWindowsJson) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        try {
            JSONArray raw = rawWindowsJson == null ? new JSONArray() : new JSONArray(rawWindowsJson);
            JSONArray clean = new JSONArray();
            long now = System.currentTimeMillis();
            for (int i = 0; i < raw.length() && clean.length() < MAX_STORED_WINDOWS; i++) {
                JSONObject item = raw.optJSONObject(i);
                if (item == null) continue;
                long startAt = item.optLong("startAt", 0L);
                long endAt = item.optLong("endAt", 0L);
                if (startAt <= 0L || endAt <= startAt || endAt <= now) continue;
                JSONObject norm = new JSONObject();
                norm.put("startAt", startAt);
                norm.put("endAt", endAt);
                clean.put(norm);
            }
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_WINDOWS, clean.toString()).apply();
            reschedule(appContext);
        } catch (Exception ignored) {}
    }

    static synchronized void restore(Context context) {
        if (context == null) return;
        reschedule(context.getApplicationContext());
    }

    static synchronized void reschedule(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);

        int prevCount = Math.max(0, Math.min(MAX_WINDOWS, prefs.getInt(KEY_SCHEDULED_COUNT, 0)));
        if (am != null) {
            for (int i = 0; i < prevCount; i++) {
                cancelPending(appContext, am, ACTION_DND_ON, REQUEST_BASE + i * 2);
                cancelPending(appContext, am, ACTION_DND_OFF, REQUEST_BASE + i * 2 + 1);
            }
        }

        boolean enabled = prefs.getBoolean(KEY_ENABLED, false);
        if (!enabled || !isGranted(appContext) || am == null) {
            prefs.edit().putInt(KEY_SCHEDULED_COUNT, 0).apply();
            if (!isSingleClassActive(prefs) || !isGranted(appContext)) {
                restoreIfManaged(appContext, prefs);
            }
            return;
        }

        long leadMs = (prefs.getInt(KEY_LEAD_MINUTES, 1) >= 5 ? 5L : 1L) * 60_000L;
        long now = System.currentTimeMillis();
        int scheduled = 0;
        long refillAt = 0;
        boolean insideWindowNow = false;

        try {
            JSONArray windows = new JSONArray(prefs.getString(KEY_WINDOWS, "[]"));
            for (int i = 0; i < windows.length() && scheduled < MAX_WINDOWS; i++) {
                JSONObject win = windows.optJSONObject(i);
                if (win == null) continue;
                long startAt = win.optLong("startAt", 0L);
                long endAt = win.optLong("endAt", 0L);
                if (startAt <= 0L || endAt <= now) continue;
                long onAt = startAt - leadMs;
                if (onAt <= now && endAt > now) {
                    insideWindowNow = true;
                } else if (onAt > now) {
                    scheduleExact(
                        appContext,
                        am,
                        ACTION_DND_ON,
                        REQUEST_BASE + scheduled * 2,
                        onAt
                    );
                }
                scheduleExact(
                    appContext,
                    am,
                    ACTION_DND_OFF,
                    REQUEST_BASE + scheduled * 2 + 1,
                    endAt
                );
                scheduled += 1;
                if (scheduled == MAX_WINDOWS / 2) refillAt = endAt;
            }
        } catch (Exception ignored) {}

        prefs.edit().putInt(KEY_SCHEDULED_COUNT, scheduled)
            .putLong(KEY_REFILL_AT, scheduled == MAX_WINDOWS ? refillAt : 0L).apply();
        if (insideWindowNow) {
            handleDndOn(appContext);
        } else {
            restoreIfManaged(appContext, prefs);
        }
    }

    static synchronized boolean isGlobalEnabled(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context
            .getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ENABLED, false);
    }

    static synchronized boolean activateForSingleClass(Context context, long endAtMs) {
        if (context == null) return false;
        Context appContext = context.getApplicationContext();
        if (!isGranted(appContext)) {
            openSettings(appContext);
            showToast(appContext, "请先授予「广工课表」勿扰模式访问权限");
            return false;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        NotificationManager nm =
            (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
        AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
        if (nm == null) return false;
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            int current = nm.getCurrentInterruptionFilter();
            if (current != NotificationManager.INTERRUPTION_FILTER_ALL
                && !prefs.getBoolean(KEY_ACTIVE_BY_APP, false)) {
                showToast(appContext, "当前已处于勿扰状态，将保持你的原设置");
                return true;
            }
            if (current == NotificationManager.INTERRUPTION_FILTER_ALL
                && !prefs.getBoolean(KEY_ACTIVE_BY_APP, false)) {
                prefs.edit()
                    .putInt(KEY_PREV_FILTER, current)
                    .putBoolean(KEY_ACTIVE_BY_APP, true)
                    .apply();
            }
            if (current == NotificationManager.INTERRUPTION_FILTER_ALL) {
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            }
        } catch (Exception ignored) {
            return false;
        }

        long now = System.currentTimeMillis();
        long offAt = endAtMs > now + 60_000L ? endAtMs : now + 90L * 60_000L;
        prefs.edit().putLong(KEY_ONE_CLASS_UNTIL, offAt).apply();
        if (am != null) {
            cancelPending(appContext, am, ACTION_DND_OFF, REQUEST_ONE_CLASS_OFF);
            scheduleExact(appContext, am, ACTION_DND_OFF, REQUEST_ONE_CLASS_OFF, offAt);
        }
        showToast(appContext, "已开启本节勿扰，下课后自动恢复");
        return true;
    }

    private static void showToast(Context appContext, String message) {
        try {
            new android.os.Handler(android.os.Looper.getMainLooper()).post(() ->
                android.widget.Toast.makeText(appContext, message, android.widget.Toast.LENGTH_SHORT).show()
            );
        } catch (Exception ignored) {}
    }

    static synchronized void handleDndOn(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false) || !isGranted(appContext)) return;
        NotificationManager nm =
            (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            int current = nm.getCurrentInterruptionFilter();
            if (current == NotificationManager.INTERRUPTION_FILTER_ALL) {
                prefs.edit()
                    .putInt(KEY_PREV_FILTER, current)
                    .putBoolean(KEY_ACTIVE_BY_APP, true)
                    .apply();
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            }
        } catch (Exception ignored) {}
    }

    static synchronized void handleDndOff(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long refillAt = prefs.getLong(KEY_REFILL_AT, 0L);
        if (refillAt > 0 && System.currentTimeMillis() >= refillAt && prefs.getBoolean(KEY_ENABLED, false)) {
            reschedule(appContext);
            return;
        }
        restoreIfManaged(appContext, prefs);
    }

    private static boolean isSingleClassActive(SharedPreferences prefs) {
        return prefs != null && prefs.getLong(KEY_ONE_CLASS_UNTIL, 0L) > System.currentTimeMillis();
    }

    static synchronized void clearAll(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
        int prevCount = Math.max(0, Math.min(MAX_WINDOWS, prefs.getInt(KEY_SCHEDULED_COUNT, 0)));
        if (am != null) {
            for (int i = 0; i < prevCount; i++) {
                cancelPending(appContext, am, ACTION_DND_ON, REQUEST_BASE + i * 2);
                cancelPending(appContext, am, ACTION_DND_OFF, REQUEST_BASE + i * 2 + 1);
            }
            cancelPending(appContext, am, ACTION_DND_OFF, REQUEST_ONE_CLASS_OFF);
        }
        restoreIfManaged(appContext, prefs);
        prefs.edit().clear().apply();
    }

    private static void restoreIfManaged(Context appContext, SharedPreferences prefs) {
        prefs.edit().putLong(KEY_ONE_CLASS_UNTIL, 0L).apply();
        if (!prefs.getBoolean(KEY_ACTIVE_BY_APP, false)) return;
        prefs.edit().putBoolean(KEY_ACTIVE_BY_APP, false).apply();
        if (!isGranted(appContext) || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        NotificationManager nm =
            (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try {
            int prev = prefs.getInt(KEY_PREV_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL);
            if (prev <= 0) prev = NotificationManager.INTERRUPTION_FILTER_ALL;
            nm.setInterruptionFilter(prev);
        } catch (Exception ignored) {}
    }

    private static void scheduleExact(
        Context context,
        AlarmManager am,
        String action,
        int requestCode,
        long triggerAt
    ) {
        PendingIntent pi = buildPending(context, action, requestCode, PendingIntent.FLAG_UPDATE_CURRENT);
        if (pi == null) return;
        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (Exception ignored) {}
    }

    private static void cancelPending(
        Context context,
        AlarmManager am,
        String action,
        int requestCode
    ) {
        PendingIntent pi = buildPending(context, action, requestCode, PendingIntent.FLAG_NO_CREATE);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static PendingIntent buildPending(
        Context context,
        String action,
        int requestCode,
        int baseFlags
    ) {
        Intent intent = new Intent(context, CourseReminderReceiver.class);
        intent.setAction(action);
        int flags = baseFlags;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }
}
