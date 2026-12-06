package edu.gdut.schedule;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class ThreeModuleLargeWidgetProvider extends AppWidgetProvider {
    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null) return;
        if (ScheduleComboWidgetProvider.ACTION_COMPLETE_WIDGET_TASK.equals(intent.getAction())) {
            String taskId = intent.getStringExtra(CourseReminderReceiver.EXTRA_TASK_ID);
            if (taskId != null && !taskId.isEmpty()) {
                WidgetDataStore.markTaskCompleted(context, taskId);
                FocusNotificationDispatcher.cancel(
                    context,
                    CourseReminderReceiver.PINNED_TASK_NOTIFICATION_ID
                );
            }
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, manager, appWidgetId);
        }
        notifyDataChanged(context, manager, appWidgetIds);
    }

    static void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_three_large);
        WidgetStyleHelper.applyWidgetBackground(
            context,
            views,
            R.id.widget_3l_root,
            R.id.widget_3l_bg_image,
            R.id.widget_3l_bg_scrim
        );
        WidgetStyleHelper.applyBottomFade(context, views, R.id.widget_3l_bottom_fade);
        JSONObject data = WidgetDataStore.loadWidgetData(context);

        String weekLabel = data.optString("weekLabel", "广工课表");
        JSONArray today = data.optJSONArray("todayCourses");
        if (today == null) today = data.optJSONArray("courses");
        JSONArray tomorrow = data.optJSONArray("tomorrowCourses");
        int todayCount = today != null ? today.length() : 0;
        int tomorrowCount = tomorrow != null ? tomorrow.length() : 0;
        int pendingCount = data.optInt("pendingCount", 0);

        views.setTextViewText(R.id.widget_3l_week, weekLabel);
        views.setTextViewText(
            R.id.widget_3l_summary,
            "今 " + todayCount + " · 明 " + tomorrowCount + " · 待 " + pendingCount
        );

        PendingIntent launchPi = CourseReminderReceiver.appIntent(context);
        views.setOnClickPendingIntent(R.id.widget_3l_root, launchPi);
        views.setOnClickPendingIntent(R.id.widget_3l_header, launchPi);
        views.setOnClickPendingIntent(R.id.widget_3l_today_empty, launchPi);
        views.setOnClickPendingIntent(R.id.widget_3l_tomorrow_empty, launchPi);
        views.setOnClickPendingIntent(R.id.widget_3l_ddl_empty, launchPi);
        WidgetStyleHelper.applyRowBackground(context, views, R.id.widget_3l_today_empty_bg);
        WidgetStyleHelper.applyRowBackground(context, views, R.id.widget_3l_tomorrow_empty_bg);
        WidgetStyleHelper.applyRowBackground(context, views, R.id.widget_3l_ddl_empty_bg);

        bindList(
            context,
            views,
            appWidgetId,
            R.id.widget_3l_today_list,
            R.id.widget_3l_today_empty,
            WidgetListService.SECTION_TODAY,
            ThreeModuleCompactWidgetProvider.courseTemplatePendingIntent(context, appWidgetId, 3)
        );
        bindList(
            context,
            views,
            appWidgetId,
            R.id.widget_3l_tomorrow_list,
            R.id.widget_3l_tomorrow_empty,
            WidgetListService.SECTION_TOMORROW,
            ThreeModuleCompactWidgetProvider.courseTemplatePendingIntent(context, appWidgetId, 4)
        );
        bindList(
            context,
            views,
            appWidgetId,
            R.id.widget_3l_ddl_list,
            R.id.widget_3l_ddl_empty,
            WidgetListService.SECTION_TASKS,
            ThreeModuleCompactWidgetProvider.taskTemplatePendingIntent(
                context,
                ThreeModuleLargeWidgetProvider.class,
                appWidgetId
            )
        );

        manager.updateAppWidget(appWidgetId, views);
    }

    static void notifyDataChanged(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        if (appWidgetIds == null || appWidgetIds.length == 0) return;
        manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_3l_today_list);
        manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_3l_tomorrow_list);
        manager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_3l_ddl_list);
    }

    private static void bindList(
        Context context,
        RemoteViews views,
        int appWidgetId,
        int listId,
        int emptyId,
        String section,
        PendingIntent templatePi
    ) {
        Intent serviceIntent = new Intent(context, WidgetListService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.putExtra(WidgetListService.EXTRA_SECTION, section);
        serviceIntent.putExtra(WidgetListService.EXTRA_COMPACT, false);
        serviceIntent.setData(
            Uri.parse("gdutwidget://list/" + appWidgetId + "/" + section + "/large")
        );
        views.setRemoteAdapter(listId, serviceIntent);
        views.setEmptyView(listId, emptyId);
        views.setPendingIntentTemplate(listId, templatePi);
    }
}
