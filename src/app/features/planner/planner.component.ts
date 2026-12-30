import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { DateService } from '../../core/date/date.service';
import { PlannerActions } from './store/planner.actions';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { T } from '../../t.const';
import { CdkDropListGroup } from '@angular/cdk/drag-drop';
import { PlannerPlanViewComponent } from './planner-plan-view/planner-plan-view.component';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { PlannerCalendarNavComponent } from './planner-calendar-nav/planner-calendar-nav.component';
import { PlannerService } from './planner.service';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectPlannerDayMap } from './store/planner.selectors';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { Log } from '../../core/log';
import { Task } from '../tasks/task.model';
import { TaskArchiveOrchestratorService } from '../tasks/task-archive-orchestrator.service';
import { DialogViewArchivedTaskComponent } from '../tasks/dialog-view-archived-task/dialog-view-archived-task.component';
import { selectAllTasks } from '../tasks/store/task.selectors';

type OverviewTab = 'history' | 'plan';

interface HistoryItem {
  task: Task;
  completedAt: number;
  dateKey: string;
  meta: string;
}

interface HistoryGroup {
  dateKey: string;
  label: string;
  items: HistoryItem[];
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

@Component({
  selector: 'planner',
  templateUrl: './planner.component.html',
  styleUrl: './planner.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CdkDropListGroup,
    PlannerPlanViewComponent,
    CdkScrollable,
    PlannerCalendarNavComponent,
    MatIconModule,
  ],
})
export class PlannerComponent {
  private _store = inject(Store);
  private _dateService = inject(DateService);
  private _plannerService = inject(PlannerService);
  private _globalTrackingIntervalService = inject(GlobalTrackingIntervalService);
  private _taskArchiveOrchestrator = inject(TaskArchiveOrchestratorService);
  private _matDialog = inject(MatDialog);
  layoutService = inject(LayoutService);

  readonly T = T;
  readonly activeTab = signal<OverviewTab>('history');

  private _days = toSignal(this._plannerService.days$, { initialValue: [] });
  private _activeTasks = toSignal(this._store.select(selectAllTasks), {
    initialValue: [] as Task[],
  });
  private _archivedTasks = signal<Task[]>([]);
  private _plannerDayMap = toSignal(this._store.select(selectPlannerDayMap), {
    initialValue: {},
  });
  private _prevDaysWithTasksKey = '';
  private _prevDaysWithTasks: ReadonlySet<string> = new Set();
  daysWithTasks = computed<ReadonlySet<string>>(() => {
    const days = this._days();
    const plannerDayMap = this._plannerDayMap();
    const dayDates = new Set(
      Object.entries(plannerDayMap)
        .filter(([, tasks]) => tasks.length > 0)
        .map(([dayDate]) => dayDate),
    );
    for (const day of days) {
      if (day.tasks.length > 0) {
        dayDates.add(day.dayDate);
      }
    }
    const sortedDayDates = [...dayDates].sort();
    const key = sortedDayDates.join(',');
    if (key === this._prevDaysWithTasksKey) {
      return this._prevDaysWithTasks;
    }
    this._prevDaysWithTasksKey = key;
    this._prevDaysWithTasks = new Set(sortedDayDates);
    return this._prevDaysWithTasks;
  });

  readonly historyGroups = computed<HistoryGroup[]>(() => {
    const tasksById = new Map<string, Task>();
    for (const task of [...this._activeTasks(), ...this._archivedTasks()]) {
      if (!task.isDone || task.parentId) {
        continue;
      }
      tasksById.set(task.id, task);
    }

    const items: HistoryItem[] = [];
    for (const task of tasksById.values()) {
      const completedAt =
        task.doneOn ?? task.modified ?? task.dueWithTime ?? task.created ?? 0;
      if (!completedAt) {
        continue;
      }
      items.push({
        task,
        completedAt,
        dateKey: this._dateKey(completedAt),
        meta: this._historyMeta(task, completedAt),
      });
    }
    items.sort((a, b) => b.completedAt - a.completedAt);

    const groups: HistoryGroup[] = [];
    for (const item of items) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.dateKey === item.dateKey) {
        lastGroup.items.push(item);
      } else {
        groups.push({
          dateKey: item.dateKey,
          label: this._dayLabel(item.completedAt),
          items: [item],
        });
      }
    }
    return groups;
  });

  readonly historyCount = computed(() =>
    this.historyGroups().reduce((total, group) => total + group.items.length, 0),
  );

  constructor() {
    void this._loadArchivedTasks();
    this._globalTrackingIntervalService.todayDateStr$
      .pipe(takeUntilDestroyed())
      .subscribe(() =>
        this._store.dispatch(
          PlannerActions.cleanupOldPlannerDays({ today: this._dateService.todayStr() }),
        ),
      );
  }

  setTab(tab: OverviewTab): void {
    this.activeTab.set(tab);
  }

  openHistoryTask(task: Task): void {
    this._matDialog
      .open(DialogViewArchivedTaskComponent, {
        restoreFocus: true,
        data: { task },
      })
      .afterClosed()
      .subscribe(() => {
        void this.reloadHistory();
      });
  }

  async reloadHistory(): Promise<void> {
    await this._loadArchivedTasks();
  }

  private async _loadArchivedTasks(): Promise<void> {
    try {
      this._archivedTasks.set(await this._taskArchiveOrchestrator.getArchivedTasks());
    } catch (error) {
      Log.warn('Overview: failed to load archived tasks', error);
    }
  }

  private _historyMeta(task: Task, completedAt: number): string {
    const date = new Date(completedAt);
    const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    const prefix = task.doneOn ? '完成' : task.dueWithTime ? '安排' : '记录';
    const duration = this._formatDuration(task.timeSpent ?? 0);
    return duration ? `${prefix} ${time} · ${duration}` : `${prefix} ${time}`;
  }

  private _formatDuration(ms: number): string {
    if (!ms || ms < 60000) {
      return '';
    }
    const totalMinutes = Math.round(ms / 60000);
    if (totalMinutes < 60) {
      return `${totalMinutes} 分钟`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  }

  private _dateKey(ts: number): string {
    const date = new Date(ts);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  private _dayLabel(ts: number): string {
    const date = new Date(ts);
    const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(date);
    const year =
      date.getFullYear() === new Date().getFullYear() ? '' : `${date.getFullYear()}年`;
    return `${year}${date.getMonth() + 1}月${date.getDate()}日 · ${weekday}`;
  }
}
