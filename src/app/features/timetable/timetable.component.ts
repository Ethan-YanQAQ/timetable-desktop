import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Store } from '@ngrx/store';

import { DateService } from '../../core/date/date.service';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { isValidSplitTime } from '../../util/is-valid-split-time';
import { TaskRepeatCfg } from '../task-repeat-cfg/task-repeat-cfg.model';
import { DialogEditTaskRepeatCfgComponent } from '../task-repeat-cfg/dialog-edit-task-repeat-cfg/dialog-edit-task-repeat-cfg.component';
import { isRepeatCfgPaused } from '../task-repeat-cfg/is-repeat-cfg-paused.util';
import { getNextRepeatOccurrence } from '../task-repeat-cfg/store/get-next-repeat-occurrence.util';
import { getRepeatDueWithTime } from '../task-repeat-cfg/store/get-repeat-due-with-time.util';
import { selectAllTaskRepeatCfgs } from '../task-repeat-cfg/store/task-repeat-cfg.selectors';
import { Task } from '../tasks/task.model';
import { TaskSchedulingService } from '../tasks/task-scheduling.service';
import { TaskService } from '../tasks/task.service';
import { selectAllTasks } from '../tasks/store/task.selectors';

const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 23;
const DEFAULT_DURATION_MS = 60 * 60 * 1000;
const CLICK_SNAP_MINUTES = 5;
const MAX_START_MINUTE = 1435; // 23:55
const MAX_END_MINUTE = 1439; // 23:59
const STORAGE_START_HOUR = 'tt-start-hour';
const STORAGE_END_HOUR = 'tt-end-hour';

interface TimetableDay {
  date: Date;
  key: string;
  weekday: string;
  dateLabel: string;
  isToday: boolean;
  isPast: boolean;
}

interface RawBlock {
  task: Task;
  startMin: number;
  endMin: number;
  timeLabel: string;
  isRepeating?: boolean;
  repeatCfg?: TaskRepeatCfg;
}

interface LaidOutBlock extends RawBlock {
  lane: number;
  lanes: number;
}

interface TimetableBlock {
  task: Task;
  top: number;
  height: number;
  left: string;
  width: string;
  timeLabel: string;
  background: string;
  borderColor: string;
  titleColor: string;
  timeColor: string;
  compact: boolean;
  tiny: boolean;
  narrow: boolean;
  isRepeating: boolean;
  repeatCfg?: TaskRepeatCfg;
  dayKey: string;
}

interface TimetableDayColumn {
  day: TimetableDay;
  blocks: TimetableBlock[];
}

interface AddSlot {
  date: Date;
  startMin: number;
  endMin: number;
}

const loadStoredHour = (key: string, fallback: number): number => {
  try {
    const raw = localStorage.getItem(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= 24 ? n : fallback;
  } catch {
    return fallback;
  }
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

const parseTimeToMinutes = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  const hourMinutes = hours * 60;
  return hourMinutes + minutes;
};

const TASK_COLOR_PALETTE = [
  'var(--c-primary)',
  'var(--c-accent)',
  'var(--color-success)',
  'var(--color-warning)',
  'var(--color-danger)',
  'color-mix(in srgb, var(--c-primary) 55%, var(--color-success))',
];

const taskColor = (taskId: string): string => {
  let hash = 0;
  for (let i = 0; i < taskId.length; i++) {
    hash = hash * 31;
    hash = (hash + taskId.charCodeAt(i)) >>> 0;
  }
  return TASK_COLOR_PALETTE[hash % TASK_COLOR_PALETTE.length];
};

@Component({
  selector: 'sp-timetable',
  standalone: true,
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './timetable.component.html',
  styleUrl: './timetable.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimetableComponent {
  private readonly _store = inject(Store);
  private readonly _dateService = inject(DateService);
  private readonly _globalTrackingIntervalService = inject(GlobalTrackingIntervalService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _taskService = inject(TaskService);
  private readonly _taskSchedulingService = inject(TaskSchedulingService);
  private readonly _destroyRef = inject(DestroyRef);

  private readonly _todayStr = this._globalTrackingIntervalService.todayDateStr;
  private readonly _now = signal(new Date());
  private readonly _tasks = toSignal(this._store.select(selectAllTasks), {
    initialValue: [] as Task[],
  });
  private readonly _repeatCfgs = toSignal(this._store.select(selectAllTaskRepeatCfgs), {
    initialValue: [] as TaskRepeatCfg[],
  });

  readonly weekOffset = signal(0);
  readonly startHour = signal(loadStoredHour(STORAGE_START_HOUR, DEFAULT_START_HOUR));
  readonly endHour = signal(loadStoredHour(STORAGE_END_HOUR, DEFAULT_END_HOUR));
  readonly addSlot = signal<AddSlot | null>(null);

  readonly startHourOptions = Array.from({ length: 24 }, (_, i) => i);
  readonly endHourOptions = Array.from({ length: 24 }, (_, i) => i + 1);

  private readonly _addInput = viewChild<ElementRef<HTMLInputElement>>('addInput');

  constructor() {
    if (this.endHour() <= this.startHour()) {
      this.endHour.set(Math.min(24, this.startHour() + 1));
    }
    const timer = window.setInterval(() => this._now.set(new Date()), 30000);
    this._destroyRef.onDestroy(() => window.clearInterval(timer));
  }

  readonly addSlotLabel = computed(() => {
    const slot = this.addSlot();
    if (!slot) {
      return '';
    }
    return `${slot.date.getMonth() + 1}月${slot.date.getDate()}日 ${this.formatMinutes(
      slot.startMin,
    )}–${this.formatMinutes(slot.endMin)}`;
  });

  readonly slotStartValue = computed(() => {
    const slot = this.addSlot();
    return slot ? this.formatMinutes(slot.startMin) : '';
  });

  readonly slotEndValue = computed(() => {
    const slot = this.addSlot();
    return slot ? this.formatMinutes(slot.endMin) : '';
  });

  readonly slotDurationLabel = computed(() => {
    const slot = this.addSlot();
    if (!slot) {
      return '';
    }
    const minutes = slot.endMin - slot.startMin;
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
    }
    return `${minutes} 分钟`;
  });

  readonly days = computed<TimetableDay[]>(() => {
    const todayKey = this._todayStr();
    const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number);
    const monday = new Date(todayYear, todayMonth - 1, todayDay);
    const daysFromMonday = (monday.getDay() + 6) % 7;
    const weekShiftDays = this.weekOffset() * 7;
    monday.setDate(monday.getDate() - daysFromMonday + weekShiftDays);
    const weekdayFormatter = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' });
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const key = this.dateKey(date);
      return {
        date,
        key,
        weekday: weekdayFormatter.format(date),
        dateLabel: `${date.getMonth() + 1}/${date.getDate()}`,
        isToday: key === todayKey,
        isPast: key < todayKey,
      };
    });
  });

  readonly hours = computed<number[]>(() => {
    const arr: number[] = [];
    for (let h = this.startHour(); h < this.endHour(); h++) {
      arr.push(h);
    }
    return arr;
  });

  readonly hourLabels = computed<string[]>(() =>
    this.hours().map((hour) => this.formatHour(hour)),
  );

  readonly isCurrentWeek = computed(() => this.weekOffset() === 0);

  readonly nowTopPercent = computed<number | null>(() => {
    const now = this._now();
    const nowKey = this.dateKey(now);
    if (!this.days().some((day) => day.key === nowKey)) {
      return null;
    }
    const hourMinutes = now.getHours() * 60;
    const nowMinutes = hourMinutes + now.getMinutes();
    const viewStartMinutes = this.startHour() * 60;
    const viewEndMinutes = this.endHour() * 60;
    if (nowMinutes < viewStartMinutes || nowMinutes > viewEndMinutes) {
      return null;
    }
    const offsetMinutes = nowMinutes - viewStartMinutes;
    const totalViewMinutes = (this.endHour() - this.startHour()) * 60;
    return (offsetMinutes / totalViewMinutes) * 100;
  });

  readonly weekLabel = computed(() => {
    const allDays = this.days();
    const first = allDays[0].date;
    const last = allDays[6].date;
    const firstPart = `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日`;
    const lastPart =
      first.getFullYear() === last.getFullYear()
        ? `${last.getMonth() + 1}月${last.getDate()}日`
        : `${last.getFullYear()}年${last.getMonth() + 1}月${last.getDate()}日`;
    return `${firstPart} – ${lastPart}`;
  });

  readonly weekLabelShort = computed(() => {
    const allDays = this.days();
    const format = (date: Date): string =>
      `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
    return `${format(allDays[0].date)} – ${format(allDays[6].date)}`;
  });

  readonly columns = computed<TimetableDayColumn[]>(() => {
    const viewStartMin = this.startHour() * 60;
    const viewEndMin = this.endHour() * 60;
    const totalViewMinutes = viewEndMin - viewStartMin;
    const rawByDay = new Map<string, RawBlock[]>();
    const dayKeys = new Set(this.days().map((day) => day.key));
    const existingRepeatIdsByDay = new Map<string, Set<string>>();
    const startOfNextDayDiffMs = this._dateService.getStartOfNextDayDiffMs();

    for (const task of this._tasks()) {
      if (typeof task.dueWithTime !== 'number' || !task.dueWithTime) {
        continue;
      }
      const startDate = new Date(task.dueWithTime);
      const key = this.dateKey(startDate);
      if (!dayKeys.has(key)) {
        continue;
      }
      if (task.repeatCfgId) {
        const existing = existingRepeatIdsByDay.get(key) ?? new Set<string>();
        existing.add(task.repeatCfgId);
        existingRepeatIdsByDay.set(key, existing);
      }
      if (task.isDone) {
        continue;
      }
      const durationMs =
        task.timeEstimate && task.timeEstimate > 0
          ? task.timeEstimate
          : DEFAULT_DURATION_MS;
      const durationMinutes = durationMs / 60000;
      const hourMinutes = startDate.getHours() * 60;
      const startMinOfDay = hourMinutes + startDate.getMinutes();
      let startMin = startMinOfDay;
      let endMin = startMinOfDay + durationMinutes;
      if (endMin <= viewStartMin || startMin >= viewEndMin) {
        continue;
      }
      startMin = Math.max(startMin, viewStartMin) - viewStartMin;
      endMin = Math.min(endMin, viewEndMin) - viewStartMin;
      const endDate = new Date(startDate.getTime() + durationMs);
      const timeLabel = `${this.formatTime(startDate)}–${this.formatTime(endDate)}`;
      const list = rawByDay.get(key);
      const raw: RawBlock = {
        task,
        startMin,
        endMin,
        timeLabel,
        isRepeating: !!task.repeatCfgId,
      };
      if (list) {
        list.push(raw);
      } else {
        rawByDay.set(key, [raw]);
      }
    }

    // Repeat rules only produce virtual occurrences until a task instance has
    // actually been generated. Project them onto every matching visible day and
    // skip days that already have a real instance for the same repeat config.
    for (const repeatCfg of this._repeatCfgs()) {
      if (!repeatCfg.startTime || !isValidSplitTime(repeatCfg.startTime)) {
        continue;
      }
      for (const day of this.days()) {
        const existingRepeatIds = existingRepeatIdsByDay.get(day.key);
        if (
          existingRepeatIds?.has(repeatCfg.id) ||
          isRepeatCfgPaused(repeatCfg, day.key) ||
          repeatCfg.deletedInstanceDates?.includes(day.key)
        ) {
          continue;
        }
        const occurrence = getNextRepeatOccurrence(repeatCfg, day.date, {
          inclusive: true,
        });
        if (!occurrence || this.dateKey(occurrence) !== day.key) {
          continue;
        }
        const startTimestamp = getRepeatDueWithTime(
          repeatCfg.startTime,
          day.date.getTime(),
          startOfNextDayDiffMs,
        );
        const startDate = new Date(startTimestamp);
        const durationMs =
          repeatCfg.defaultEstimate && repeatCfg.defaultEstimate > 0
            ? repeatCfg.defaultEstimate
            : DEFAULT_DURATION_MS;
        const startHourMinutes = startDate.getHours() * 60;
        const startMinOfDay = startHourMinutes + startDate.getMinutes();
        const projectionDurationMinutes = durationMs / 60000;
        let startMin = startMinOfDay;
        let endMin = startMinOfDay + projectionDurationMinutes;
        if (endMin <= viewStartMin || startMin >= viewEndMin) {
          continue;
        }
        startMin = Math.max(startMin, viewStartMin) - viewStartMin;
        endMin = Math.min(endMin, viewEndMin) - viewStartMin;
        const endDate = new Date(startTimestamp + durationMs);
        const timeLabel = `${this.formatTime(startDate)}–${this.formatTime(endDate)}`;
        const projectionTask = {
          id: `repeat-projection-${repeatCfg.id}`,
          title: repeatCfg.title || '重复任务',
          projectId: repeatCfg.projectId ?? undefined,
          isDone: false,
          dueWithTime: startTimestamp,
          timeEstimate: durationMs,
        } as Task;
        const raw: RawBlock = {
          task: projectionTask,
          startMin,
          endMin,
          timeLabel,
          isRepeating: true,
          repeatCfg,
        };
        const list = rawByDay.get(day.key);
        if (list) {
          list.push(raw);
        } else {
          rawByDay.set(day.key, [raw]);
        }
      }
    }

    return this.days().map((day) => ({
      day,
      blocks: this.layoutBlocks(rawByDay.get(day.key) ?? []).map((block) => {
        const durationMinutes = block.endMin - block.startMin;
        // Percentages keep blocks minute-accurate while the CSS hour height can
        // shrink on small screens without recomputing positions in TypeScript.
        const top = (block.startMin / totalViewMinutes) * 100;
        const height = (durationMinutes / totalViewMinutes) * 100;
        const colorSeed = block.task.repeatCfgId
          ? `repeat-projection-${block.task.repeatCfgId}`
          : block.task.id;
        const color = taskColor(colorSeed);
        const isTiny = durationMinutes < 20;
        const laneWidth = 100 / block.lanes;
        const laneStart = laneWidth * block.lane;
        const gapLeft = block.lane > 0 ? 1 : 0;
        const gapRight = block.lane < block.lanes - 1 ? 1 : 0;
        const widthAdjust = gapLeft + gapRight;
        const left = gapLeft ? `calc(${laneStart}% + 1px)` : `${laneStart}%`;
        const width = widthAdjust
          ? `calc(${laneWidth}% - ${widthAdjust}px)`
          : `${laneWidth}%`;
        const gradientStart = `linear-gradient(135deg, color-mix(in srgb, ${color} 24%, var(--surface-1)) 0%`;
        const gradientEnd = `color-mix(in srgb, ${color} 14%, var(--surface-1)) 100%)`;

        return {
          task: block.task,
          top,
          height,
          left,
          width,
          timeLabel: block.timeLabel,
          background: `${gradientStart}, ${gradientEnd}`,
          borderColor: `color-mix(in srgb, ${color} 14%, transparent)`,
          titleColor: `color-mix(in srgb, ${color} 45%, var(--text-color))`,
          timeColor: `color-mix(in srgb, ${color} 25%, var(--text-color-less-intense))`,
          compact: durationMinutes < 55,
          tiny: isTiny,
          narrow: block.lanes > 1,
          isRepeating: block.isRepeating ?? !!block.repeatCfg,
          repeatCfg: block.repeatCfg,
          dayKey: day.key,
        };
      }),
    }));
  });

  shiftWeek(delta: number): void {
    this.weekOffset.update((offset) => offset + delta);
    this.addSlot.set(null);
  }

  goToday(): void {
    this.weekOffset.set(0);
    this.addSlot.set(null);
  }

  onStartHourChange(event: Event): void {
    const value = Math.round(Number((event.target as HTMLSelectElement).value));
    if (Number.isNaN(value)) {
      return;
    }
    const start = Math.min(23, Math.max(0, value));
    this.startHour.set(start);
    if (this.endHour() <= start) {
      this.endHour.set(Math.min(24, start + 1));
    }
    this.persistHours();
    this.addSlot.set(null);
  }

  onEndHourChange(event: Event): void {
    const value = Math.round(Number((event.target as HTMLSelectElement).value));
    if (Number.isNaN(value)) {
      return;
    }
    this.endHour.set(Math.min(24, Math.max(this.startHour() + 1, value)));
    this.persistHours();
    this.addSlot.set(null);
  }

  startAdd(day: TimetableDay, fallbackHour: number, event?: MouseEvent): void {
    let startMin = fallbackHour * 60;
    // A pointer click anywhere in an hour row (or inside a block's free
    // horizontal lane) picks the time under the cursor, snapped to 5 minutes.
    if (event && event.detail !== 0) {
      const target = event.currentTarget as HTMLElement | null;
      const column = target?.closest('.tt-day-body') as HTMLElement | null;
      if (column) {
        const y = event.clientY - column.getBoundingClientRect().top;
        const columnHeight = column.getBoundingClientRect().height;
        const hourStartMinutes = this.startHour() * 60;
        const totalViewMinutes = (this.endHour() - this.startHour()) * 60;
        const offsetMinutes =
          columnHeight > 0 ? (y / columnHeight) * totalViewMinutes : 0;
        const rawMinutes = hourStartMinutes + offsetMinutes;
        const snap = Math.round(rawMinutes / CLICK_SNAP_MINUTES);
        startMin = snap * CLICK_SNAP_MINUTES;
      }
    }
    startMin = Math.min(MAX_START_MINUTE, Math.max(0, startMin));
    this.addSlot.set({
      date: day.date,
      startMin,
      endMin: Math.min(MAX_END_MINUTE, startMin + 60),
    });
    window.setTimeout(() => this._addInput()?.nativeElement.focus(), 0);
  }

  startAddOnDay(day: TimetableDay): void {
    const now = new Date();
    const nowHours = now.getHours() * 60;
    const currentClockMinutes = nowHours + now.getMinutes();
    const viewStartMinutes = this.startHour() * 60;
    const baseMinutes =
      this.dateKey(now) === day.key ? currentClockMinutes : viewStartMinutes + 60;
    const rounded = Math.ceil(baseMinutes / CLICK_SNAP_MINUTES) * CLICK_SNAP_MINUTES;
    const startMin = Math.min(MAX_START_MINUTE, Math.max(viewStartMinutes, rounded));
    this.addSlot.set({
      date: day.date,
      startMin,
      endMin: Math.min(MAX_END_MINUTE, startMin + 60),
    });
    window.setTimeout(() => this._addInput()?.nativeElement.focus(), 0);
  }

  onSlotStartChange(event: Event): void {
    const value = parseTimeToMinutes((event.target as HTMLInputElement).value);
    if (value === null) {
      return;
    }
    const startMin = Math.min(MAX_START_MINUTE, value);
    this.addSlot.update((slot) => {
      if (!slot) {
        return slot;
      }
      let endMin = slot.endMin;
      if (endMin <= startMin) {
        endMin = Math.min(MAX_END_MINUTE, startMin + 60);
      }
      return { ...slot, startMin, endMin };
    });
  }

  onSlotEndChange(event: Event): void {
    const value = parseTimeToMinutes((event.target as HTMLInputElement).value);
    if (value === null) {
      return;
    }
    this.addSlot.update((slot) => {
      if (!slot) {
        return slot;
      }
      let endMin = value;
      if (endMin <= slot.startMin) {
        endMin = Math.min(MAX_END_MINUTE, slot.startMin + 5);
      }
      return { ...slot, endMin };
    });
  }

  cancelAdd(): void {
    this.addSlot.set(null);
  }

  async submitAdd(event: Event, rawTitle: string): Promise<void> {
    event.preventDefault();
    const slot = this.addSlot();
    const title = rawTitle.trim();
    if (!slot || !title) {
      return;
    }
    const due = new Date(
      slot.date.getFullYear(),
      slot.date.getMonth(),
      slot.date.getDate(),
      Math.floor(slot.startMin / 60),
      slot.startMin % 60,
      0,
      0,
    ).getTime();
    try {
      await this._taskSchedulingService.addAndSchedule(
        title,
        { timeEstimate: (slot.endMin - slot.startMin) * 60000 },
        due,
      );
      this.addSlot.set(null);
    } catch {
      // Keep the panel open so the title can be retried.
    }
  }

  openBlock(block: TimetableBlock, event?: Event): void {
    event?.stopPropagation();
    if (block.repeatCfg) {
      this._matDialog.open(DialogEditTaskRepeatCfgComponent, {
        restoreFocus: false,
        data: {
          repeatCfg: block.repeatCfg,
          targetDate: block.dayKey,
        },
      });
      return;
    }
    this._taskService.setSelectedId(block.task.id);
  }

  onBlockKeydown(block: TimetableBlock, event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.openBlock(block, event);
    }
  }

  completeTask(task: Task, event: Event): void {
    event.stopPropagation();
    this._taskService.setDone(task.id);
  }

  formatHour(hour: number): string {
    return `${pad2(hour)}:00`;
  }

  formatMinutes(minutes: number): string {
    return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
  }

  private formatTime(date: Date): string {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  private dateKey(date: Date): string {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  private persistHours(): void {
    try {
      localStorage.setItem(STORAGE_START_HOUR, String(this.startHour()));
      localStorage.setItem(STORAGE_END_HOUR, String(this.endHour()));
    } catch {
      // Storage unavailable: the chosen range lasts for this session.
    }
  }

  /**
   * Assigns overlapping blocks to side-by-side lanes. Blocks that do not overlap
   * anything get the full column width.
   */
  private layoutBlocks(rawBlocks: RawBlock[]): LaidOutBlock[] {
    const sorted = [...rawBlocks].sort(
      (a, b) => a.startMin - b.startMin || a.endMin - b.endMin,
    );
    const result: LaidOutBlock[] = [];
    let cluster: LaidOutBlock[] = [];
    let laneEnds: number[] = [];
    let clusterEnd = -1;

    const flush = (): void => {
      const lanes = Math.max(1, laneEnds.length);
      for (const block of cluster) {
        block.lanes = lanes;
        result.push(block);
      }
      cluster = [];
      laneEnds = [];
      clusterEnd = -1;
    };

    for (const raw of sorted) {
      if (cluster.length > 0 && raw.startMin >= clusterEnd) {
        flush();
      }
      let lane = laneEnds.findIndex((end) => end <= raw.startMin);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(raw.endMin);
      } else {
        laneEnds[lane] = raw.endMin;
      }
      cluster.push({ ...raw, lane, lanes: 0 });
      clusterEnd = Math.max(clusterEnd, raw.endMin);
    }
    flush();
    return result;
  }
}
