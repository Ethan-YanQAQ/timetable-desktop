import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { MatButtonModule } from '@angular/material/button';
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
import { Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { selectAllTasks } from '../tasks/store/task.selectors';
import { WorkContextType } from '../work-context/work-context.model';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { addProject } from '../project/store/project.actions';
import { DEFAULT_PROJECT } from '../project/project.const';
import { selectAllProjects } from '../project/store/project.selectors';
import { confirmDialog } from '../../util/native-dialogs';

const LONG_TERM_PLAN_PROJECT_ID = 'LONG_TERM_PLAN_PROJECT';

type OverviewTab = 'now' | 'longterm';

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
    MatButtonModule,
    MatIconModule,
  ],
})
export class PlannerComponent {
  private _store = inject(Store);
  private _dateService = inject(DateService);
  private _plannerService = inject(PlannerService);
  private _globalTrackingIntervalService = inject(GlobalTrackingIntervalService);
  private _taskService = inject(TaskService);
  layoutService = inject(LayoutService);

  readonly T = T;
  readonly activeTab = signal<OverviewTab>('now');
  readonly planDraft = signal('');
  readonly planStartDate = signal(this._dateService.todayStr());
  readonly planEndDate = signal('');
  readonly planError = signal('');

  private _days = toSignal(this._plannerService.days$, { initialValue: [] });
  private _activeTasks = toSignal(this._store.select(selectAllTasks), {
    initialValue: [] as Task[],
  });
  private _projects = toSignal(this._store.select(selectAllProjects), {
    initialValue: [],
  });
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

  readonly longTermTasks = computed<Task[]>(() =>
    this._activeTasks()
      .filter((task) => task.projectId === LONG_TERM_PLAN_PROJECT_ID && !task.parentId)
      .sort(
        (a, b) =>
          Number(a.isDone) - Number(b.isDone) || (a.created ?? 0) - (b.created ?? 0),
      ),
  );

  readonly longTermCount = computed(() => this.longTermTasks().length);

  constructor() {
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

  onPlanInput(event: Event): void {
    this.planDraft.set((event.target as HTMLInputElement).value);
  }

  onPlanStartInput(event: Event): void {
    this.planStartDate.set((event.target as HTMLInputElement).value);
    this.planError.set('');
  }

  onPlanEndInput(event: Event): void {
    this.planEndDate.set((event.target as HTMLInputElement).value);
    this.planError.set('');
  }

  addLongTermPlan(event: Event, rawTitle: string): void {
    event.preventDefault();
    const title = rawTitle.trim();
    const startDate = this.planStartDate();
    const endDate = this.planEndDate();
    if (!title || !startDate || !endDate) {
      this.planError.set('请填写计划名称、开始日期和结束日期');
      return;
    }
    if (endDate < startDate) {
      this.planError.set('结束日期不能早于开始日期');
      return;
    }
    this.planError.set('');
    this._ensureLongTermProject();
    const task = this._taskService.createNewTaskWithDefaults({
      title,
      workContextType: WorkContextType.PROJECT,
      workContextId: LONG_TERM_PLAN_PROJECT_ID,
      additional: {
        dueDay: startDate,
        deadlineDay: endDate,
      },
    });
    this._store.dispatch(
      TaskSharedActions.addTask({
        task,
        workContextId: LONG_TERM_PLAN_PROJECT_ID,
        workContextType: WorkContextType.PROJECT,
        isAddToBacklog: false,
        isAddToBottom: false,
      }),
    );
    this.planDraft.set('');
    this.planStartDate.set(this._dateService.todayStr());
    this.planEndDate.set('');
  }

  toggleLongTermPlan(task: Task): void {
    if (task.isDone) {
      this._taskService.setUnDone(task.id);
    } else {
      this._taskService.setDone(task.id);
    }
  }

  openLongTermPlan(task: Task): void {
    this._taskService.setSelectedId(task.id);
  }

  planDateRange(task: Task): string {
    if (!task.dueDay && !task.deadlineDay) {
      return '未设置起止时间';
    }
    const start = task.dueDay ? this._formatPlanDate(task.dueDay) : '未设置';
    const end = task.deadlineDay ? this._formatPlanDate(task.deadlineDay) : '未设置';
    return `${start} – ${end}`;
  }

  planStatusKey(task: Task): 'done' | 'ended' | 'upcoming' | 'active' {
    if (task.isDone) {
      return 'done';
    }
    const today = this._dateService.todayStr();
    if (task.deadlineDay && task.deadlineDay < today) {
      return 'ended';
    }
    if (task.dueDay && task.dueDay > today) {
      return 'upcoming';
    }
    return 'active';
  }

  planStatusLabel(task: Task): string {
    switch (this.planStatusKey(task)) {
      case 'done':
        return '已完成';
      case 'ended':
        return '已结束';
      case 'upcoming':
        return '未开始';
      default:
        return '进行中';
    }
  }

  planNotesPreview(task: Task): string {
    const notes = (task.notes || '')
      .replace(/[#>*_`~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return notes.length > 110 ? `${notes.slice(0, 110)}…` : notes;
  }

  deleteLongTermPlan(task: Task, event: Event): void {
    event.stopPropagation();
    if (!confirmDialog(`删除长期计划“${task.title}”？`)) {
      return;
    }
    this._taskService.remove({ ...task, subTasks: [] });
  }

  private _ensureLongTermProject(): void {
    if (this._projects().some((project) => project.id === LONG_TERM_PLAN_PROJECT_ID)) {
      return;
    }
    this._store.dispatch(
      addProject({
        project: {
          ...DEFAULT_PROJECT,
          id: LONG_TERM_PLAN_PROJECT_ID,
          title: '长期规划',
          isHiddenFromMenu: true,
        },
      }),
    );
  }

  private _formatPlanDate(dateStr: string): string {
    const parts = dateStr.split('-');
    if (parts.length !== 3) {
      return dateStr;
    }
    return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日`;
  }
}
