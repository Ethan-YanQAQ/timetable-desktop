import { ConfigFormSection, ReminderConfig } from '../global-config.model';
import { TASK_REMINDER_OPTIONS_WITHOUT_LONG_LEAD } from '../../planner/dialog-schedule-task/task-reminder-options.const';
import { T } from '../../../t.const';
import { IS_ANDROID_WEB_VIEW } from '../../../util/is-android-web-view';
import { IS_NATIVE_PLATFORM } from '../../../util/is-native-platform';
import { SOUND_OPTS } from './sound-form.const';
import { playSound } from '../../../util/play-sound';
import type { FormlyFieldConfig } from '@ngx-formly/core';

export const REMINDER_FORM_CFG: ConfigFormSection<ReminderConfig> = {
  title: T.GCF.REMINDER.TITLE,
  help: T.GCF.REMINDER.HELP,
  key: 'reminder',
  items: [
    {
      key: 'isCountdownBannerEnabled',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.REMINDER.IS_COUNTDOWN_BANNER_ENABLED,
      },
    },
    {
      key: 'countdownDuration',
      type: 'duration',
      hideExpression: (m, v, field) => !field?.model.isCountdownBannerEnabled,
      templateOptions: {
        required: true,
        label: T.GCF.REMINDER.COUNTDOWN_DURATION,
        description: T.G.DURATION_DESCRIPTION,
      },
    },
    {
      key: 'defaultTaskRemindOption',
      type: 'select',
      templateOptions: {
        required: true,
        label: T.GCF.REMINDER.DEFAULT_TASK_REMIND_OPTION,
        options: TASK_REMINDER_OPTIONS_WITHOUT_LONG_LEAD,
      },
    },
    {
      key: 'disableReminders',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.REMINDER.DISABLE_REMINDERS,
      },
    },
    {
      key: 'isFocusWindow',
      type: 'checkbox',
      templateOptions: {
        label: T.GCF.REMINDER.IS_FOCUS_WINDOW,
      },
    },
    ...(!IS_NATIVE_PLATFORM
      ? [
          {
            key: 'alarmSound' as const,
            type: 'select',
            templateOptions: {
              required: true,
              label: T.GCF.REMINDER.ALARM_SOUND,
              description: T.GCF.REMINDER.ALARM_SOUND_DESCRIPTION,
              options: SOUND_OPTS.filter((option) => option.value !== null),
              change: (field: FormlyFieldConfig) => {
                const alarmSound = field.model?.alarmSound as string | undefined;
                if (alarmSound) {
                  void playSound(alarmSound, 60);
                }
              },
            },
          },
          {
            key: 'alarmDuration' as const,
            type: 'duration',
            templateOptions: {
              required: true,
              isAllowSeconds: true,
              label: T.GCF.REMINDER.ALARM_DURATION,
              description: T.GCF.REMINDER.ALARM_DURATION_DESCRIPTION,
              min: 5000,
              max: 600000,
            },
          },
        ]
      : []),
    ...(IS_ANDROID_WEB_VIEW
      ? [
          {
            key: 'useAlarmStyleReminders' as const,
            type: 'checkbox',
            templateOptions: {
              label: T.GCF.REMINDER.USE_ALARM_STYLE_REMINDERS,
              description: T.GCF.REMINDER.USE_ALARM_STYLE_REMINDERS_DESCRIPTION,
            },
          },
        ]
      : []),
    ...(IS_NATIVE_PLATFORM
      ? [
          {
            key: 'isNotifyOnPlannedDay' as const,
            type: 'checkbox',
            templateOptions: {
              label: T.GCF.REMINDER.NOTIFY_ON_DUE_DATE,
            },
          },
          {
            key: 'dueDateNotificationHour' as const,
            type: 'input',
            hideExpression: (m: ReminderConfig) => !m.isNotifyOnPlannedDay,
            templateOptions: {
              type: 'number',
              label: T.GCF.REMINDER.DUE_DATE_NOTIFICATION_HOUR,
              min: 0,
              max: 23,
              required: true,
            },
          },
        ]
      : []),
  ],
};
