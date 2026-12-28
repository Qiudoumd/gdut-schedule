package edu.gdut.schedule;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class TodayTomorrowWidgetProvider extends AppWidgetProvider {
    @Override
    public void onEnabled(Context context) {
        super.onEnabled(context);
        FocusScheduler.scheduleNextMidnightWidgetRefresh(context);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, manager, appWidgetId);
        }
        WidgetDataStore.recordWidgetRendered(context);
        FocusScheduler.scheduleNextMidnightWidgetRefresh(context);
    }

    static void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_tomorrow);
        WidgetStyleHelper.applyWidgetBackground(
            context,
            views,
            R.id.widget_tt_root,
            R.id.widget_tt_bg_image,
            R.id.widget_tt_bg_scrim
        );
        JSONObject data = WidgetDataStore.loadWidgetData(context);

        String weekLabel = data.optString("weekLabel", "广工课表");
        JSONArray today = data.optJSONArray("todayCourses");
        if (today == null) today = data.optJSONArray("courses");
        JSONArray tomorrow = data.optJSONArray("tomorrowCourses");

        java.util.Calendar now = java.util.Calendar.getInstance();
        int minute = now.get(java.util.Calendar.HOUR_OF_DAY) * 60 + now.get(java.util.Calendar.MINUTE);
        JSONObject current = null;
        int remaining = 0, boundary = 1440;
        for (int i = 0; today != null && i < today.length(); i++) {
            JSONObject entry = today.optJSONObject(i);
            if (entry == null) continue;
            int end = minuteOfDay(entry.optString("endTime"));
            if (end <= minute) continue;
            if (current == null) current = entry;
            boundary = Math.min(boundary, end);
            remaining++;
        }
        if (boundary < 1440) FocusScheduler.scheduleWidgetCourseEnd(context, boundary);
        JSONObject next = tomorrow == null ? null : tomorrow.optJSONObject(0);
        boolean dark = (context.getResources().getConfiguration().uiMode &
            android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        if (dark) {
            views.setInt(R.id.widget_tt_root, "setBackgroundColor", 0xff202a39);
            views.setTextColor(R.id.widget_tt_summary, 0xffedf2ff);
            views.setTextColor(R.id.widget_tt_week, 0xffbdc8dc);
            views.setTextColor(R.id.widget_tt_tomorrow_row_0, 0xffedf2ff);
            views.setInt(R.id.widget_tt_today_row_0, "setBackgroundColor", 0xff284467);
            views.setTextColor(R.id.widget_tt_today_name_0, 0xffa9caff);
            views.setTextColor(R.id.widget_tt_today_meta_0, 0xffc6ddff);
        }
        views.setTextViewText(R.id.widget_tt_week, weekLabel);
        views.setTextViewText(R.id.widget_tt_summary, remaining > 1 ? "今日课程 · 余 " + remaining + " 节" : "今日课程");
        PendingIntent launch = CourseReminderReceiver.appIntent(context);
        views.setOnClickPendingIntent(R.id.widget_tt_root, launch);
        String empty = today == null ? "请打开课表同步" : today.length() == 0 ? "今日无课" : "今日课程已结束";
        views.setTextViewText(R.id.widget_tt_today_name_0, current == null ? empty : current.optString("name"));
        views.setViewVisibility(R.id.widget_tt_today_meta_0, current == null ? View.GONE : View.VISIBLE);
        if (current != null) {
            String room = current.optString("room");
            views.setTextViewText(R.id.widget_tt_today_meta_0, current.optString("startTime") + " – "
                + current.optString("endTime") + (room.isEmpty() ? "" : " · " + room));
        }
        views.setOnClickPendingIntent(R.id.widget_tt_today_row_0, CourseReminderReceiver.courseIntent(
            context, current, data.optString("dateKey"), -101));
        views.setTextViewText(R.id.widget_tt_tomorrow_row_0, next == null ? (tomorrow == null ? "" : "明日无课")
            : "明天 " + next.optString("startTime") + " · " + next.optString("name")
            + (tomorrow.length() > 1 ? " 等 " + tomorrow.length() + " 门" : ""));
        views.setOnClickPendingIntent(R.id.widget_tt_tomorrow_row_0, CourseReminderReceiver.courseIntent(
            context, next, data.optString("tomorrowDateKey"), -102));
        manager.updateAppWidget(appWidgetId, views);
    }

    private static int minuteOfDay(String clock) {
        try {
            String[] parts = clock.split(":");
            return Integer.parseInt(parts[0]) * 60 + Integer.parseInt(parts[1]);
        } catch (RuntimeException invalid) {
            return 1440;
        }
    }
}
