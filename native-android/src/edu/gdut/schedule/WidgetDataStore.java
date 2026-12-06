package edu.gdut.schedule;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

final class WidgetDataStore {
    private static final String PREFS = "gdut_widget_prefs";
    private static final String KEY_WIDGET_DATA = "widget_data";
    private static final String KEY_COMPLETED_IDS = "completed_task_ids";
    private static final String KEY_WIDGET_BG_ENABLED = "widget_bg_enabled";
    private static final String KEY_WIDGET_BG_OPACITY = "widget_bg_opacity";
    private static final String KEY_WIDGET_SCRIM_ALPHA = "widget_scrim_alpha";
    static final int DEFAULT_BG_OPACITY = 95;
    static final int DEFAULT_SCRIM_ALPHA = 35;

    private WidgetDataStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void saveWidgetData(Context context, String json) {
        if (context == null || json == null) return;
        prefs(context).edit().putString(KEY_WIDGET_DATA, json).apply();
        refreshAllWidgets(context);
    }

    static JSONObject loadWidgetData(Context context) {
        try {
            String raw = prefs(context).getString(KEY_WIDGET_DATA, "");
            if (raw == null || raw.isEmpty()) return new JSONObject();
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    static void markTaskCompleted(Context context, String taskId) {
        if (context == null || taskId == null || taskId.trim().isEmpty()) return;
        String cleanId = taskId.trim();
        SharedPreferences p = prefs(context);

        try {
            JSONArray completed = new JSONArray(p.getString(KEY_COMPLETED_IDS, "[]"));
            boolean exists = false;
            for (int i = 0; i < completed.length(); i++) {
                if (cleanId.equals(completed.optString(i))) {
                    exists = true;
                    break;
                }
            }
            if (!exists) completed.put(cleanId);
            p.edit().putString(KEY_COMPLETED_IDS, completed.toString()).apply();
        } catch (Exception ignored) {
            JSONArray fallback = new JSONArray();
            fallback.put(cleanId);
            p.edit().putString(KEY_COMPLETED_IDS, fallback.toString()).apply();
        }

        try {
            JSONObject data = loadWidgetData(context);
            JSONArray tasks = data.optJSONArray("tasks");
            if (tasks != null) {
                JSONArray remaining = new JSONArray();
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject item = tasks.optJSONObject(i);
                    if (item != null && !cleanId.equals(item.optString("id"))) {
                        remaining.put(item);
                    }
                }
                data.put("tasks", remaining);
                int prevCount = data.optInt("pendingCount", remaining.length());
                data.put("pendingCount", Math.max(remaining.length(), Math.max(0, prevCount - 1)));
                p.edit().putString(KEY_WIDGET_DATA, data.toString()).apply();
            }
        } catch (Exception ignored) {}

        refreshAllWidgets(context);
    }

    static boolean hasCompletedTaskIds(Context context) {
        if (context == null) return false;
        String raw = prefs(context).getString(KEY_COMPLETED_IDS, "");
        return raw != null && !raw.isEmpty() && !"[]".equals(raw);
    }

    static String consumeCompletedTaskIds(Context context) {
        if (context == null) return "[]";
        SharedPreferences p = prefs(context);
        String raw = p.getString(KEY_COMPLETED_IDS, "[]");
        p.edit().remove(KEY_COMPLETED_IDS).apply();
        return raw == null || raw.isEmpty() ? "[]" : raw;
    }

    static boolean isWidgetBgEnabled(Context context) {
        return context != null && prefs(context).getBoolean(KEY_WIDGET_BG_ENABLED, false);
    }

    static void setWidgetBgEnabled(Context context, boolean enabled) {
        if (context == null) return;
        prefs(context).edit().putBoolean(KEY_WIDGET_BG_ENABLED, enabled).apply();
        refreshAllWidgets(context);
    }

    static int getWidgetBgOpacity(Context context) {
        if (context == null) return DEFAULT_BG_OPACITY;
        return Math.max(0, Math.min(100, prefs(context).getInt(KEY_WIDGET_BG_OPACITY, DEFAULT_BG_OPACITY)));
    }

    static int getWidgetScrimAlpha(Context context) {
        if (context == null) return DEFAULT_SCRIM_ALPHA;
        return Math.max(0, Math.min(85, prefs(context).getInt(KEY_WIDGET_SCRIM_ALPHA, DEFAULT_SCRIM_ALPHA)));
    }

    static void setWidgetAppearance(Context context, int bgOpacity, int scrimAlpha) {
        if (context == null) return;
        int clampedOpacity = Math.max(0, Math.min(100, bgOpacity));
        int clampedScrim = Math.max(0, Math.min(85, scrimAlpha));
        prefs(context).edit()
            .putInt(KEY_WIDGET_BG_OPACITY, clampedOpacity)
            .putInt(KEY_WIDGET_SCRIM_ALPHA, clampedScrim)
            .apply();
        refreshAllWidgets(context);
    }

    static String getWidgetAppearanceJson(Context context) {
        try {
            JSONObject obj = new JSONObject();
            boolean hasImage = isWidgetBgEnabled(context) && WidgetStyleHelper.widgetBgFile(context).exists();
            obj.put("hasImage", hasImage);
            obj.put("bgOpacity", getWidgetBgOpacity(context));
            obj.put("scrimAlpha", getWidgetScrimAlpha(context));
            return obj.toString();
        } catch (Exception ignored) {
            return "{}";
        }
    }

    static void refreshAllWidgets(Context context) {
        if (context == null) return;
        Context app = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        if (manager == null) return;
        for (int id : manager.getAppWidgetIds(new ComponentName(app, ScheduleComboWidgetProvider.class))) {
            ScheduleComboWidgetProvider.updateWidget(app, manager, id);
        }
        for (int id : manager.getAppWidgetIds(new ComponentName(app, TodoOnlyWidgetProvider.class))) {
            TodoOnlyWidgetProvider.updateWidget(app, manager, id);
        }
        for (int id : manager.getAppWidgetIds(new ComponentName(app, TodoCompactWidgetProvider.class))) {
            TodoCompactWidgetProvider.updateWidget(app, manager, id);
        }
        for (int id : manager.getAppWidgetIds(new ComponentName(app, CourseCompactWidgetProvider.class))) {
            CourseCompactWidgetProvider.updateWidget(app, manager, id);
        }
        for (int id : manager.getAppWidgetIds(new ComponentName(app, TodayTomorrowWidgetProvider.class))) {
            TodayTomorrowWidgetProvider.updateWidget(app, manager, id);
        }
        int[] threeCompactIds = manager.getAppWidgetIds(new ComponentName(app, ThreeModuleCompactWidgetProvider.class));
        for (int id : threeCompactIds) {
            ThreeModuleCompactWidgetProvider.updateWidget(app, manager, id);
        }
        ThreeModuleCompactWidgetProvider.notifyDataChanged(app, manager, threeCompactIds);
        int[] threeLargeIds = manager.getAppWidgetIds(new ComponentName(app, ThreeModuleLargeWidgetProvider.class));
        for (int id : threeLargeIds) {
            ThreeModuleLargeWidgetProvider.updateWidget(app, manager, id);
        }
        ThreeModuleLargeWidgetProvider.notifyDataChanged(app, manager, threeLargeIds);
    }
}
