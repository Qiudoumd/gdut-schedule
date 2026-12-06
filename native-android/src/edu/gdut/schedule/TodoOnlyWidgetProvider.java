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

public class TodoOnlyWidgetProvider extends AppWidgetProvider {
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
    }

    static void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_todo);
        JSONObject data = WidgetDataStore.loadWidgetData(context);

        int pendingCount = data.optInt("pendingCount", 0);
        views.setTextViewText(R.id.widget_todo_heading, pendingCount + " 项待办");

        PendingIntent launchPi = CourseReminderReceiver.appIntent(context);
        views.setOnClickPendingIntent(R.id.widget_todo_header, launchPi);
        views.setOnClickPendingIntent(R.id.widget_todo_empty, launchPi);

        int[] rowIds = { R.id.widget_todo_row_0, R.id.widget_todo_row_1, R.id.widget_todo_row_2 };
        int[] titleIds = { R.id.widget_todo_title_0, R.id.widget_todo_title_1, R.id.widget_todo_title_2 };
        int[] dueIds = { R.id.widget_todo_due_0, R.id.widget_todo_due_1, R.id.widget_todo_due_2 };
        JSONArray tasks = data.optJSONArray("tasks");
        int taskCount = tasks != null ? Math.min(3, tasks.length()) : 0;
        views.setViewVisibility(R.id.widget_todo_empty, taskCount == 0 ? View.VISIBLE : View.GONE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;

        for (int i = 0; i < 3; i++) {
            if (i < taskCount) {
                JSONObject t = tasks.optJSONObject(i);
                String taskId = t != null ? t.optString("id", "") : "";
                String title = t != null ? t.optString("title", "") : "";
                String badge = t != null ? t.optString("badge", "") : "";
                views.setViewVisibility(rowIds[i], View.VISIBLE);
                views.setTextViewText(titleIds[i], title);
                views.setTextViewText(dueIds[i], badge);

                Intent complete = new Intent(context, TodoOnlyWidgetProvider.class);
                complete.setAction(ScheduleComboWidgetProvider.ACTION_COMPLETE_WIDGET_TASK);
                complete.putExtra(CourseReminderReceiver.EXTRA_TASK_ID, taskId);
                PendingIntent pi = PendingIntent.getBroadcast(
                    context,
                    Math.abs(("todo-done-" + taskId + "-" + i).hashCode()),
                    complete,
                    flags
                );
                views.setOnClickPendingIntent(rowIds[i], pi);
            } else {
                views.setViewVisibility(rowIds[i], View.GONE);
            }
        }

        manager.updateAppWidget(appWidgetId, views);
    }
}
