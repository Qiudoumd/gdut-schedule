package edu.gdut.schedule;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class ScheduleComboWidgetProvider extends AppWidgetProvider {
    static final String ACTION_COMPLETE_WIDGET_TASK = "edu.gdut.schedule.WIDGET_COMPLETE_TASK";

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null) return;
        if (ACTION_COMPLETE_WIDGET_TASK.equals(intent.getAction())) {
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
    }

    static void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_combo);
        JSONObject data = WidgetDataStore.loadWidgetData(context);

        String weekLabel = data.optString("weekLabel", "广工课表");
        int pendingCount = data.optInt("pendingCount", 0);
        String courseHeader = data.optString("courseHeader", "今日课程");

        views.setTextViewText(R.id.widget_combo_week, weekLabel);
        views.setTextViewText(R.id.widget_combo_count, pendingCount + " 项待办");
        views.setTextViewText(R.id.widget_course_col_title, courseHeader);

        PendingIntent launchPi = CourseReminderReceiver.appIntent(context);
        views.setOnClickPendingIntent(R.id.widget_combo_header, launchPi);
        views.setOnClickPendingIntent(R.id.widget_course_empty, launchPi);
        views.setOnClickPendingIntent(R.id.widget_combo_todo_empty, launchPi);

        int[] courseRowIds = { R.id.widget_course_row_0, R.id.widget_course_row_1, R.id.widget_course_row_2 };
        int[] courseNameIds = { R.id.widget_course_name_0, R.id.widget_course_name_1, R.id.widget_course_name_2 };
        int[] courseMetaIds = { R.id.widget_course_meta_0, R.id.widget_course_meta_1, R.id.widget_course_meta_2 };
        JSONArray courses = data.optJSONArray("courses");
        int courseCount = courses != null ? Math.min(3, courses.length()) : 0;
        views.setViewVisibility(R.id.widget_course_empty, courseCount == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < 3; i++) {
            if (i < courseCount) {
                JSONObject c = courses.optJSONObject(i);
                String name = c != null ? c.optString("name", "") : "";
                String period = c != null ? c.optString("period", "") : "";
                String room = c != null ? c.optString("room", "") : "";
                String meta = room.isEmpty() ? period : (period + " · " + room);
                views.setViewVisibility(courseRowIds[i], View.VISIBLE);
                views.setTextViewText(courseNameIds[i], name);
                views.setTextViewText(courseMetaIds[i], meta);
                views.setOnClickPendingIntent(courseRowIds[i], launchPi);
            } else {
                views.setViewVisibility(courseRowIds[i], View.GONE);
            }
        }

        int[] todoRowIds = { R.id.widget_combo_todo_row_0, R.id.widget_combo_todo_row_1, R.id.widget_combo_todo_row_2 };
        int[] todoTitleIds = { R.id.widget_combo_todo_title_0, R.id.widget_combo_todo_title_1, R.id.widget_combo_todo_title_2 };
        int[] todoDueIds = { R.id.widget_combo_todo_due_0, R.id.widget_combo_todo_due_1, R.id.widget_combo_todo_due_2 };
        JSONArray tasks = data.optJSONArray("tasks");
        int taskCount = tasks != null ? Math.min(3, tasks.length()) : 0;
        views.setViewVisibility(R.id.widget_combo_todo_empty, taskCount == 0 ? View.VISIBLE : View.GONE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;

        for (int i = 0; i < 3; i++) {
            if (i < taskCount) {
                JSONObject t = tasks.optJSONObject(i);
                String taskId = t != null ? t.optString("id", "") : "";
                String title = t != null ? t.optString("title", "") : "";
                String badge = t != null ? t.optString("badge", "") : "";
                views.setViewVisibility(todoRowIds[i], View.VISIBLE);
                views.setTextViewText(todoTitleIds[i], title);
                views.setTextViewText(todoDueIds[i], badge);

                Intent complete = new Intent(context, ScheduleComboWidgetProvider.class);
                complete.setAction(ACTION_COMPLETE_WIDGET_TASK);
                complete.putExtra(CourseReminderReceiver.EXTRA_TASK_ID, taskId);
                PendingIntent pi = PendingIntent.getBroadcast(
                    context,
                    Math.abs(("combo-done-" + taskId + "-" + i).hashCode()),
                    complete,
                    flags
                );
                views.setOnClickPendingIntent(todoRowIds[i], pi);
            } else {
                views.setViewVisibility(todoRowIds[i], View.GONE);
            }
        }

        manager.updateAppWidget(appWidgetId, views);
    }
}
