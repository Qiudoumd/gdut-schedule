package edu.gdut.schedule;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class WidgetListService extends RemoteViewsService {
    static final String EXTRA_SECTION = "edu.gdut.schedule.WIDGET_SECTION";
    static final String EXTRA_COMPACT = "edu.gdut.schedule.WIDGET_COMPACT";
    static final String SECTION_TODAY = "today";
    static final String SECTION_TOMORROW = "tomorrow";
    static final String SECTION_TASKS = "tasks";

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        String section = intent != null ? intent.getStringExtra(EXTRA_SECTION) : SECTION_TODAY;
        if (section == null || section.isEmpty()) section = SECTION_TODAY;
        boolean compact = intent == null || intent.getBooleanExtra(EXTRA_COMPACT, true);
        return new WidgetListFactory(getApplicationContext(), section, compact);
    }

    private static final class WidgetListFactory implements RemoteViewsFactory {
        private final Context context;
        private final String section;
        private final boolean compact;
        private final Object lock = new Object();
        private final List<JSONObject> items = new ArrayList<>();

        WidgetListFactory(Context context, String section, boolean compact) {
            this.context = context;
            this.section = section;
            this.compact = compact;
        }

        @Override
        public void onCreate() {
            onDataSetChanged();
        }

        @Override
        public void onDataSetChanged() {
            JSONObject data = WidgetDataStore.loadWidgetData(context);
            JSONArray source = null;
            if (SECTION_TASKS.equals(section)) {
                source = data.optJSONArray("tasks");
            } else if (SECTION_TOMORROW.equals(section)) {
                source = data.optJSONArray("tomorrowCourses");
            } else {
                source = data.optJSONArray("todayCourses");
                if (source == null) source = data.optJSONArray("courses");
            }
            List<JSONObject> next = new ArrayList<>();
            if (source != null) {
                for (int i = 0; i < source.length(); i++) {
                    JSONObject item = source.optJSONObject(i);
                    if (item != null) next.add(item);
                }
            }
            synchronized (lock) {
                items.clear();
                items.addAll(next);
            }
        }

        @Override
        public void onDestroy() {
            synchronized (lock) {
                items.clear();
            }
        }

        @Override
        public int getCount() {
            synchronized (lock) {
                return items.size();
            }
        }

        @Override
        public RemoteViews getViewAt(int position) {
            JSONObject item;
            synchronized (lock) {
                if (position < 0 || position >= items.size()) return null;
                item = items.get(position);
            }
            if (SECTION_TASKS.equals(section)) {
                int layoutId = compact
                    ? R.layout.widget_item_task_compact
                    : R.layout.widget_item_task_large;
                RemoteViews rv = new RemoteViews(context.getPackageName(), layoutId);
                String taskId = item.optString("id", "");
                String title = item.optString("title", "");
                String badge = item.optString("badge", "");
                String level = item.optString("level", "");
                rv.setTextViewText(R.id.widget_item_title, title);
                rv.setTextViewText(R.id.widget_item_badge, badge);

                int badgeColor;
                if ("overdue".equals(level) || "urgent".equals(level)) {
                    badgeColor = context.getColor(R.color.widget_danger);
                } else if ("soon".equals(level)) {
                    badgeColor = context.getColor(R.color.widget_warn);
                } else {
                    badgeColor = context.getColor(R.color.widget_accent);
                }
                rv.setTextColor(R.id.widget_item_badge, badgeColor);
                WidgetStyleHelper.applyRowBackground(context, rv, R.id.widget_item_bg);

                Intent fillIn = new Intent();
                fillIn.putExtra(CourseReminderReceiver.EXTRA_TASK_ID, taskId);
                rv.setOnClickFillInIntent(R.id.widget_item_root, fillIn);
                return rv;
            }

            int layoutId = compact
                ? R.layout.widget_item_course_compact
                : R.layout.widget_item_course_large;
            RemoteViews rv = new RemoteViews(context.getPackageName(), layoutId);
            String name = item.optString("name", "");
            String period = item.optString("period", "");
            String room = item.optString("room", "");
            String sub = room.isEmpty() ? period : (period + " · " + room);
            rv.setTextViewText(R.id.widget_item_title, name);
            rv.setTextViewText(R.id.widget_item_sub, sub);
            WidgetStyleHelper.applyRowBackground(context, rv, R.id.widget_item_bg);
            rv.setOnClickFillInIntent(R.id.widget_item_root, new Intent());
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            JSONObject item;
            synchronized (lock) {
                if (position < 0 || position >= items.size()) return position;
                item = items.get(position);
            }
            String key =
                item.optString("id", "")
                    + "|"
                    + item.optString("name", "")
                    + "|"
                    + item.optString("title", "")
                    + "|"
                    + item.optString("period", "")
                    + "|"
                    + item.optString("room", "")
                    + "|"
                    + item.optString("due", "")
                    + "|"
                    + item.optString("badge", "")
                    + "|"
                    + position;
            return ((long) key.hashCode() << 32) ^ (position & 0xffffffffL);
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
