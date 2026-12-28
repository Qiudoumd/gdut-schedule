package edu.gdut.schedule;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.app.PendingIntent;

import org.json.JSONObject;

public class CourseReminderReceiver extends BroadcastReceiver {
    static final String ACTION_SHOW = "edu.gdut.schedule.SHOW_FOCUS";
    static final String ACTION_UPDATE = "edu.gdut.schedule.UPDATE_FOCUS";
    static final String ACTION_CANCEL = "edu.gdut.schedule.CANCEL_FOCUS";
    static final String ACTION_REPLENISH = "edu.gdut.schedule.REPLENISH_FOCUS";
    static final String ACTION_WIDGET_MIDNIGHT_REFRESH = "edu.gdut.schedule.WIDGET_MIDNIGHT_REFRESH";
    static final String ACTION_WIDGET_SAFETY_REFRESH = "edu.gdut.schedule.WIDGET_SAFETY_REFRESH";
    static final String ACTION_TEST = "edu.gdut.schedule.TEST_FOCUS";
    static final String ACTION_TEST_CANCEL = "edu.gdut.schedule.TEST_CANCEL_FOCUS";
    static final String ACTION_DISMISS_ISLAND = "edu.gdut.schedule.DISMISS_ISLAND";
    static final String ACTION_COMPLETE_TASK = "edu.gdut.schedule.COMPLETE_TASK";
    static final String EXTRA_EVENT = "event";
    static final String EXTRA_UPDATE_REQUEST_CODE = "update_request_code";
    static final String EXTRA_NOTIFICATION_ID = "notification_id";
    static final String EXTRA_TASK_ID = "task_id";
    static final String EXTRA_EVENT_ID = "event_id";
    static final String EXTRA_EXPIRE_AT = "expire_at";
    static final String CHANNEL_ID = "course_focus";
    static final String CHANNEL_SILENT_ID = "course_focus_silent";
    static final int NOTIFICATION_ID = 4301;
    static final int TEST_COURSE_NOTIFICATION_ID = 4303;
    static final int TEST_EXAM_NOTIFICATION_ID = 4304;
    static final int TEST_COURSE_DAY_NOTIFICATION_ID = 4305;
    static final int PINNED_TASK_NOTIFICATION_ID = 4306;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (FocusScheduler.isScheduleAlarm(intent.getAction())) {
            synchronized (FocusScheduler.class) {
                if (FocusScheduler.isCurrentAlarm(context, intent)) handleIntent(context, intent);
            }
        } else {
            handleIntent(context, intent);
        }
    }

    private void handleIntent(Context context, Intent intent) {
        try {
            String action = intent.getAction();
            if (AutoDndHelper.ACTION_DND_ON.equals(action)) {
                AutoDndHelper.handleDndOn(context);
                return;
            }
            if (AutoDndHelper.ACTION_DND_OFF.equals(action)) {
                AutoDndHelper.handleDndOff(context);
                return;
            }
            if (AutoDndHelper.ACTION_DND_ONE_CLASS.equals(action)) {
                long endAt = intent.getLongExtra(AutoDndHelper.EXTRA_END_AT, 0L);
                AutoDndHelper.activateForSingleClass(context, endAt);
                return;
            }
            int notificationId =
                intent.getIntExtra(EXTRA_NOTIFICATION_ID, NOTIFICATION_ID);
            if (ACTION_CANCEL.equals(action) || ACTION_DISMISS_ISLAND.equals(action)) {
                if (ACTION_DISMISS_ISLAND.equals(action)) {
                    String eventId = intent.getStringExtra(EXTRA_EVENT_ID);
                    long expireAt = intent.getLongExtra(EXTRA_EXPIRE_AT, 0L);
                    if (eventId != null && !eventId.isEmpty()) {
                        FocusScheduler.markEventDismissed(context, eventId, expireAt);
                    }
                }
                FocusNotificationDispatcher.cancel(context, notificationId);
                return;
            }
            if (ACTION_COMPLETE_TASK.equals(action)) {
                String taskId = intent.getStringExtra(EXTRA_TASK_ID);
                if (taskId != null && !taskId.isEmpty()) {
                    WidgetDataStore.markTaskCompleted(context, taskId);
                    CalendarSyncHelper.deleteSyncedTaskEvent(context, taskId);
                    if (WidgetDataStore.clearPinnedTaskIfMatches(context, taskId)) {
                        FocusNotificationDispatcher.cancel(
                            context,
                            PINNED_TASK_NOTIFICATION_ID
                        );
                    }
                }
                if (notificationId > 0) {
                    FocusNotificationDispatcher.cancel(context, notificationId);
                }
                return;
            }
            if (ACTION_WIDGET_MIDNIGHT_REFRESH.equals(action)
                || ACTION_WIDGET_SAFETY_REFRESH.equals(action)) {
                PendingResult pending = goAsync();
                Context appContext = context.getApplicationContext();
                boolean forceRefresh = ACTION_WIDGET_MIDNIGHT_REFRESH.equals(action);
                new Thread(
                    () -> {
                        try {
                            if (forceRefresh || WidgetDataStore.needsPeriodicRefresh(appContext)) {
                                WidgetDataStore.refreshAllWidgets(appContext);
                            }
                            AutoDndHelper.reschedule(appContext);
                            FocusScheduler.scheduleNextMidnightWidgetRefresh(appContext);
                        } catch (Exception ignored) {
                        } finally {
                            pending.finish();
                        }
                    },
                    "widget-midnight-refresh"
                ).start();
                return;
            }
            if (ACTION_REPLENISH.equals(action)) {
                PendingResult pending = goAsync();
                Context appContext = context.getApplicationContext();
                new Thread(
                    () -> {
                        try {
                            FocusScheduler.restore(appContext);
                            AutoDndHelper.reschedule(appContext);
                        } catch (Exception ignored) {
                        } finally {
                            pending.finish();
                        }
                    },
                    "focus-replenish"
                ).start();
                return;
            }
            if (ACTION_TEST.equals(action)) {
                FocusNotificationDispatcher.showTest(context);
                return;
            }
            if (ACTION_TEST_CANCEL.equals(action)) {
                FocusNotificationDispatcher.cancel(
                    context,
                    TEST_COURSE_NOTIFICATION_ID
                );
                FocusNotificationDispatcher.cancel(
                    context,
                    TEST_EXAM_NOTIFICATION_ID
                );
                FocusNotificationDispatcher.cancel(
                    context,
                    TEST_COURSE_DAY_NOTIFICATION_ID
                );
                return;
            }
            if (ACTION_SHOW.equals(action)) {
                String raw = intent.getStringExtra(EXTRA_EVENT);
                if (raw != null) {
                    JSONObject event = new JSONObject(raw);
                    if (isExpired(event) || FocusScheduler.isEventDismissed(context, event.optString("id", ""))) {
                        FocusNotificationDispatcher.cancel(context, notificationId);
                    } else {
                        if (event.optLong("notifyAt", 0) > System.currentTimeMillis()) return;
                        if (!event.toString().equals(displayedEvents(context).get(notificationId))) {
                            showEvent(context, event, notificationId);
                        }
                    }
                }
                if (WidgetDataStore.needsRefreshForToday(context)) {
                    PendingResult pending = goAsync();
                    Context appContext = context.getApplicationContext();
                    new Thread(
                        () -> {
                            try {
                                WidgetDataStore.refreshAllWidgets(appContext);
                                FocusScheduler.scheduleNextMidnightWidgetRefresh(appContext);
                            } catch (Exception ignored) {
                            } finally {
                                pending.finish();
                            }
                        },
                        "widget-piggyback-refresh"
                    ).start();
                }
                return;
            }
            if (ACTION_UPDATE.equals(action)) {
                String raw = intent.getStringExtra(EXTRA_EVENT);
                if (raw == null) return;
                JSONObject event = new JSONObject(raw);
                if (isExpired(event)) {
                    FocusNotificationDispatcher.cancel(context, notificationId);
                    return;
                }
                if (!isNotificationActive(context, notificationId)) {
                    return;
                }
                if ("course".equals(event.optString("kind", "course"))) {
                    FocusNotificationDispatcher.showCourse(
                        context,
                        event,
                        notificationId
                    );
                    FocusScheduler.scheduleNextUpdate(
                        context,
                        event,
                        intent.getIntExtra(EXTRA_UPDATE_REQUEST_CODE, 0)
                    );
                }
            }
        } catch (Exception ignored) {
            // A malformed alarm must never crash the app.
        }
    }

    private static final String EVENT_SNAPSHOT = "gdut.event.snapshot";

    static java.util.Map<Integer,String> displayedEvents(Context context) {
        java.util.Map<Integer,String> active = new java.util.HashMap<>();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) try {
            for (android.service.notification.StatusBarNotification item : manager.getActiveNotifications()) {
                String snapshot = item.getNotification().extras.getString(EVENT_SNAPSHOT);
                if (snapshot != null) active.put(item.getId(), snapshot);
            }
        } catch (RuntimeException ignored) {}
        return active;
    }

    static void attachExpiry(Notification.Builder builder, JSONObject event) {
        long expiry = event.optLong("expireAt", event.optLong("endAt", 0));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && expiry > 0) {
            builder.setTimeoutAfter(Math.max(1L, expiry - System.currentTimeMillis()));
        }
    }

    static void attachSchedule(Notification.Builder builder, JSONObject event) {
        if (event == null || event.optInt("notificationId") <= 0) return;
        builder.getExtras().putString(EVENT_SNAPSHOT, event.toString());
        attachExpiry(builder, event);
    }

    private static boolean isNotificationActive(Context context, int notificationId) {
        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;
        try {
            for (android.service.notification.StatusBarNotification item : manager.getActiveNotifications()) {
                if (item.getId() == notificationId) return true;
            }
            return false;
        } catch (Exception ignored) {
            return true;
        }
    }

    private static boolean isExpired(JSONObject event) {
        long endAt = event.optLong("endAt", 0);
        long expireAt = event.optLong("expireAt", endAt);
        return expireAt > 0 && expireAt <= System.currentTimeMillis();
    }

    private static void showEvent(Context context, JSONObject event, int notificationId) {
        String kind = event.optString("kind", "course");
        if ("course".equals(kind)) {
            FocusNotificationDispatcher.showCourse(context, event, notificationId);
        } else {
            FocusNotificationDispatcher.showTimedNotice(
                context,
                event,
                notificationId
            );
        }
        WearableRelayHelper.relayIfEnabled(context, event);
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "课程与考试焦点提醒", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("上课前、考试及截止前 2 小时的单次提醒（绝不循环响铃）");
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);

        NotificationChannel silentChannel = new NotificationChannel(
            CHANNEL_SILENT_ID,
            "日程静默预警与盯办",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        silentChannel.setDescription("7天/3天/1天/早间静默预警与手动上岛盯办，0响铃0震动");
        silentChannel.setSound(null, null);
        silentChannel.enableVibration(false);
        manager.createNotificationChannel(silentChannel);
    }

    static final String COURSE_TARGET = "edu.gdut.schedule.COURSE_TARGET";

    static PendingIntent courseIntent(Context context, JSONObject course, String date, int slot) {
        if (course == null || date.isEmpty()) return appIntent(context);
        Intent launch = new Intent(context, MainActivity.class);
        launch.setAction(COURSE_TARGET + "." + slot);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launch.putExtra(COURSE_TARGET, new org.json.JSONArray()
            .put(date).put(course.optInt("startPeriod")).put(course.optString("name"))
            .put(course.optString("room")).put(course.optString("teacher")).put(course.optBoolean("group",false)).toString());
        return PendingIntent.getActivity(context, slot, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent appIntent(Context context) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, 0, launch, flags);
    }

    static Notification.Builder baseBuilder(Context context) {
        return baseBuilder(context, false);
    }

    static Notification.Builder baseBuilder(Context context, boolean silent) {
        ensureChannel(context);
        String channelId = silent ? CHANNEL_SILENT_ID : CHANNEL_ID;
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(context, channelId)
            : new Notification.Builder(context);
        builder.setSmallIcon(R.drawable.ic_notification)
            .setColor(Color.parseColor("#0B57D0"))
            .setContentIntent(appIntent(context))
            .setAutoCancel(false)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_EVENT);
        if (silent && Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            builder.setSound(null).setVibrate(null);
        }
        return builder;
    }

    static void attachTaskActions(
        Notification.Builder builder,
        Context context,
        JSONObject event,
        int notificationId
    ) {
        if (builder == null || context == null || event == null) return;
        String taskId = event.optString("taskId", "");
        if (taskId.isEmpty()) return;

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;

        Intent completeIntent = new Intent(context, CourseReminderReceiver.class);
        completeIntent.setAction(ACTION_COMPLETE_TASK);
        completeIntent.putExtra(EXTRA_TASK_ID, taskId);
        completeIntent.putExtra(EXTRA_NOTIFICATION_ID, notificationId);
        PendingIntent completePi = PendingIntent.getBroadcast(
            context,
            ("done-" + taskId + "-" + notificationId).hashCode() & 0x7fffffff,
            completeIntent,
            flags
        );

        builder.addAction(0, "标记已完成", completePi);
        String kind = event.optString("kind", "");
        if ("task-milestone".equals(kind) || "task-day".equals(kind)) {
            Intent dismissIntent = new Intent(context, CourseReminderReceiver.class);
            dismissIntent.setAction(ACTION_DISMISS_ISLAND);
            dismissIntent.putExtra(EXTRA_NOTIFICATION_ID, notificationId);
            String eventId = event.optString("id", "");
            if (!eventId.isEmpty()) {
                dismissIntent.putExtra(EXTRA_EVENT_ID, eventId);
                dismissIntent.putExtra(
                    EXTRA_EXPIRE_AT,
                    event.optLong("expireAt", event.optLong("endAt", 0L))
                );
            }
            PendingIntent dismissPi = PendingIntent.getBroadcast(
                context,
                ("dismiss-" + notificationId).hashCode() & 0x7fffffff,
                dismissIntent,
                flags
            );
            builder.addAction(0, "已知晓", dismissPi);
        }
    }

    static void attachCourseDndAction(
        Notification.Builder builder,
        Context context,
        JSONObject event,
        int notificationId
    ) {
        if (builder == null || context == null || event == null) return;
        if (!"course".equals(event.optString("kind", "course"))) return;
        JSONObject target = event.optJSONObject("courseTarget");
        if (target != null) {
            builder.setContentIntent(courseIntent(context, target,
                event.optString("dateKey", ""), notificationId));
        }
        if (AutoDndHelper.isGlobalEnabled(context)) return;

        long now = System.currentTimeMillis();
        long startAt = event.optLong("startAt", 0L);
        long endAt = event.optLong("endAt", 0L);
        if (endAt <= now) {
            endAt = startAt > now ? startAt + 95L * 60_000L : now + 90L * 60_000L;
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;

        if (!AutoDndHelper.isGranted(context)) {
            PendingIntent permPi = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    Intent permIntent = new Intent(android.provider.Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (permIntent.resolveActivity(context.getPackageManager()) != null) {
                        permPi = PendingIntent.getActivity(
                            context,
                            ("dnd-perm-" + notificationId).hashCode() & 0x7fffffff,
                            permIntent,
                            flags
                        );
                    }
                } catch (Exception ignored) {
                    permPi = null;
                }
            }
            builder.addAction(0, "本节勿扰", permPi != null ? permPi : appIntent(context));
            return;
        }

        Intent dndIntent = new Intent(context, CourseReminderReceiver.class);
        dndIntent.setAction(AutoDndHelper.ACTION_DND_ONE_CLASS);
        dndIntent.putExtra(AutoDndHelper.EXTRA_END_AT, endAt);
        PendingIntent dndPi = PendingIntent.getBroadcast(
            context,
            ("dnd-one-" + notificationId).hashCode() & 0x7fffffff,
            dndIntent,
            flags
        );
        builder.addAction(0, "本节勿扰", dndPi);
    }
}
