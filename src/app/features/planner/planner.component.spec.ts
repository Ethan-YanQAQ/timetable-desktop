import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PlannerComponent } from './planner.component';
import { PlannerService } from './planner.service';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectPlannerDayMap } from './store/planner.selectors';
import { signal } from '@angular/core';
import { PlannerDay } from './planner.model';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { PlannerActions } from './store/planner.actions';
import { selectAllTasks } from '../tasks/store/task.selectors';
import { Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { selectAllProjects } from '../project/store/project.selectors';
import { addProject } from '../project/store/project.actions';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { WorkContextType } from '../work-context/work-context.model';

describe('PlannerComponent', () => {
  let fixture: ComponentFixture<PlannerComponent>;
  let component: PlannerComponent;
  let mockPlannerService: jasmine.SpyObj<PlannerService>;
  let mockDateService: jasmine.SpyObj<DateService>;
  let mockLayoutService: { isXs: ReturnType<typeof signal<boolean>> };
  let days$: BehaviorSubject<PlannerDay[]>;
  let todayDateStr$: BehaviorSubject<string>;
  let mockTaskService: jasmine.SpyObj<TaskService>;

  const makePlannerDay = (dayDate: string, taskCount: number): PlannerDay => ({
    dayDate,
    tasks: Array.from({ length: taskCount }, (_, i) => ({
      id: `task-${dayDate}-${i}`,
    })) as any,
    timeEstimate: 0,
    timeLimit: 0,
    itemsTotal: taskCount,
    deadlineTasks: [],
    noStartTimeRepeatProjections: [],
    allDayEvents: [],
    scheduledIItems: [],
  });

  beforeEach(async () => {
    days$ = new BehaviorSubject<PlannerDay[]>([]);
    todayDateStr$ = new BehaviorSubject<string>('2026-02-16');

    mockPlannerService = jasmine.createSpyObj('PlannerService', [
      'loadMoreDays',
      'resetScrollState',
      'ensureDayLoaded',
    ]);
    mockPlannerService.days$ = days$;
    mockPlannerService.isLoadingMore$ = new BehaviorSubject<boolean>(false);

    mockDateService = jasmine.createSpyObj('DateService', ['todayStr']);
    mockDateService.todayStr.and.returnValue('2026-02-16');

    mockLayoutService = {
      isXs: signal(false),
    };
    mockTaskService = jasmine.createSpyObj('TaskService', [
      'createNewTaskWithDefaults',
      'setDone',
      'setUnDone',
      'setSelectedId',
      'remove',
    ]);
    mockTaskService.createNewTaskWithDefaults.and.returnValue({
      id: 'new-plan-task',
      title: '学习英语',
      projectId: 'LONG_TERM_PLAN_PROJECT',
      isDone: false,
      created: 100,
    } as Task);

    await TestBed.configureTestingModule({
      imports: [PlannerComponent],
      providers: [
        { provide: PlannerService, useValue: mockPlannerService },
        { provide: DateService, useValue: mockDateService },
        { provide: LayoutService, useValue: mockLayoutService },
        { provide: GlobalTrackingIntervalService, useValue: { todayDateStr$ } },
        { provide: TaskService, useValue: mockTaskService },
        provideMockStore({
          selectors: [
            {
              selector: selectPlannerDayMap,
              value: {},
            },
            {
              selector: selectAllTasks,
              value: [] as Task[],
            },
            {
              selector: selectAllProjects,
              value: [],
            },
          ],
        }),
      ],
    })
      .overrideComponent(PlannerComponent, {
        set: { imports: [], template: '' },
      })
      .compileComponents();

    spyOn(TestBed.inject(MockStore), 'dispatch').and.callThrough();
    fixture = TestBed.createComponent(PlannerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(MockStore).resetSelectors();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens on the current arrangements tab by default', () => {
    expect(component.activeTab()).toBe('now');
  });

  describe('planner cleanup dispatch', () => {
    const cleanupCalls = (): number =>
      (TestBed.inject(MockStore).dispatch as jasmine.Spy).calls
        .allArgs()
        .filter(([a]) => a.type === PlannerActions.cleanupOldPlannerDays.type).length;

    it('dispatches once on init', () => {
      expect(cleanupCalls()).toBe(1);
    });

    it('re-dispatches when the logical day changes', () => {
      todayDateStr$.next('2026-02-17');

      expect(cleanupCalls()).toBe(2);
    });
  });

  describe('daysWithTasks', () => {
    it('should return a Set of day dates where tasks.length > 0', () => {
      days$.next([
        makePlannerDay('2026-02-16', 2),
        makePlannerDay('2026-02-17', 0),
        makePlannerDay('2026-02-18', 1),
      ]);
      fixture.detectChanges();

      const result = component.daysWithTasks();

      expect(result).toBeInstanceOf(Set);
      expect(result.size).toBe(2);
      expect(result.has('2026-02-16')).toBeTrue();
      expect(result.has('2026-02-18')).toBeTrue();
      expect(result.has('2026-02-17')).toBeFalse();
    });

    it('should return the same Set reference when day dates have not changed', () => {
      days$.next([makePlannerDay('2026-02-16', 2), makePlannerDay('2026-02-17', 0)]);
      fixture.detectChanges();

      const firstResult = component.daysWithTasks();

      // Emit new days with same structure (same day dates with tasks)
      days$.next([makePlannerDay('2026-02-16', 5), makePlannerDay('2026-02-17', 0)]);
      fixture.detectChanges();

      const secondResult = component.daysWithTasks();

      expect(secondResult).toBe(firstResult);
    });

    it('should return a new Set reference when day dates change', () => {
      days$.next([makePlannerDay('2026-02-16', 2), makePlannerDay('2026-02-17', 0)]);
      fixture.detectChanges();

      const firstResult = component.daysWithTasks();

      // Now the second day also has tasks
      days$.next([makePlannerDay('2026-02-16', 2), makePlannerDay('2026-02-17', 3)]);
      fixture.detectChanges();

      const secondResult = component.daysWithTasks();

      expect(secondResult).not.toBe(firstResult);
      expect(secondResult.size).toBe(2);
      expect(secondResult.has('2026-02-17')).toBeTrue();
    });

    it('should return an empty Set when no days have tasks', () => {
      days$.next([makePlannerDay('2026-02-16', 0), makePlannerDay('2026-02-17', 0)]);
      fixture.detectChanges();

      const result = component.daysWithTasks();

      expect(result.size).toBe(0);
    });

    it('should return an empty Set when days array is empty', () => {
      days$.next([]);
      fixture.detectChanges();

      const result = component.daysWithTasks();

      expect(result.size).toBe(0);
    });

    it('should include persisted task dates outside the loaded render window', () => {
      const outOfWindowDay = '2026-02-26';
      days$.next([
        makePlannerDay('2026-02-16', 0),
        makePlannerDay('2026-02-17', 0),
        makePlannerDay('2026-02-18', 0),
        makePlannerDay('2026-02-19', 0),
        makePlannerDay('2026-02-20', 0),
      ]);
      TestBed.inject(MockStore).overrideSelector(selectPlannerDayMap, {
        [outOfWindowDay]: makePlannerDay(outOfWindowDay, 1).tasks,
      });
      TestBed.inject(MockStore).refreshState();
      fixture.detectChanges();

      expect(component.daysWithTasks().has(outOfWindowDay)).toBeTrue();
    });
  });

  describe('long-term plan', () => {
    const makePlan = (
      id: string,
      title: string,
      created: number,
      isDone = false,
      projectId = 'LONG_TERM_PLAN_PROJECT',
      extra: Partial<Task> = {},
    ): Task =>
      ({
        id,
        title,
        created,
        isDone,
        projectId,
        ...extra,
      }) as Task;

    it('lists only plans from the dedicated project, open plans first', () => {
      TestBed.inject(MockStore).overrideSelector(selectAllTasks, [
        makePlan('done', '已完成计划', 1, true),
        makePlan('other', '普通任务', 2, false, 'INBOX_PROJECT'),
        makePlan('open-later', '较新的计划', 20),
        makePlan('open-earlier', '较早的计划', 10),
      ]);
      TestBed.inject(MockStore).refreshState();
      fixture.detectChanges();

      expect(component.longTermCount()).toBe(3);
      expect(component.longTermTasks().map((task) => task.id)).toEqual([
        'open-earlier',
        'open-later',
        'done',
      ]);
    });

    it('creates the hidden project and adds the plan there', () => {
      component.planStartDate.set('2027-01-01');
      component.planEndDate.set('2027-06-30');
      component.addLongTermPlan(new Event('submit'), '学习英语');

      const calls = (TestBed.inject(MockStore).dispatch as jasmine.Spy).calls.allArgs();
      const projectAction = calls.find(([action]) => action.type === addProject.type);
      const taskAction = calls.find(
        ([action]) => action.type === TaskSharedActions.addTask.type,
      );

      expect(projectAction).toBeTruthy();
      expect(projectAction?.[0].project.id).toBe('LONG_TERM_PLAN_PROJECT');
      expect(projectAction?.[0].project.title).toBe('长期规划');
      expect(projectAction?.[0].project.isHiddenFromMenu).toBeTrue();
      expect(taskAction).toBeTruthy();
      expect(taskAction?.[0].task.projectId).toBe('LONG_TERM_PLAN_PROJECT');
      expect(taskAction?.[0].workContextId).toBe('LONG_TERM_PLAN_PROJECT');
      expect(taskAction?.[0].workContextType).toBe(WorkContextType.PROJECT);
      expect(mockTaskService.createNewTaskWithDefaults).toHaveBeenCalledWith(
        jasmine.objectContaining({
          title: '学习英语',
          workContextId: 'LONG_TERM_PLAN_PROJECT',
          additional: {
            dueDay: '2027-01-01',
            deadlineDay: '2027-06-30',
          },
        }),
      );
      expect(component.planDraft()).toBe('');
      expect(component.planStartDate()).toBe('2026-02-16');
      expect(component.planEndDate()).toBe('');
    });

    it('does not create anything for an empty title', () => {
      component.planStartDate.set('2027-01-01');
      component.planEndDate.set('2027-06-30');
      component.addLongTermPlan(new Event('submit'), '   ');

      expect(mockTaskService.createNewTaskWithDefaults).not.toHaveBeenCalled();
    });

    it('requires both dates and rejects an end date before the start', () => {
      component.planEndDate.set('');
      component.addLongTermPlan(new Event('submit'), '学习英语');
      expect(component.planError()).toContain('请填写');
      expect(mockTaskService.createNewTaskWithDefaults).not.toHaveBeenCalled();

      component.planStartDate.set('2027-06-30');
      component.planEndDate.set('2027-01-01');
      component.addLongTermPlan(new Event('submit'), '学习英语');
      expect(component.planError()).toBe('结束日期不能早于开始日期');
      expect(mockTaskService.createNewTaskWithDefaults).not.toHaveBeenCalled();
    });

    it('shows a date range and derives the plan status', () => {
      const active = makePlan(
        'active',
        '进行中计划',
        1,
        false,
        'LONG_TERM_PLAN_PROJECT',
        {
          dueDay: '2026-01-01',
          deadlineDay: '2026-03-31',
        },
      );
      const upcoming = makePlan(
        'upcoming',
        '未开始计划',
        2,
        false,
        'LONG_TERM_PLAN_PROJECT',
        {
          dueDay: '2026-03-01',
          deadlineDay: '2026-06-30',
        },
      );
      const ended = makePlan('ended', '已结束计划', 3, false, 'LONG_TERM_PLAN_PROJECT', {
        dueDay: '2025-10-01',
        deadlineDay: '2025-12-31',
      });

      expect(component.planDateRange(active)).toBe('2026年1月1日 – 2026年3月31日');
      expect(component.planStatusKey(active)).toBe('active');
      expect(component.planStatusLabel(active)).toBe('进行中');
      expect(component.planStatusKey(upcoming)).toBe('upcoming');
      expect(component.planStatusLabel(upcoming)).toBe('未开始');
      expect(component.planStatusKey(ended)).toBe('ended');
      expect(component.planStatusLabel(ended)).toBe('已结束');
      expect(component.planDateRange(makePlan('none', '无日期', 4))).toBe(
        '未设置起止时间',
      );
    });

    it('toggles a plan between done and undone', () => {
      const openPlan = makePlan('open', '计划', 1);
      const donePlan = makePlan('done', '已完成', 2, true);

      component.toggleLongTermPlan(openPlan);
      component.toggleLongTermPlan(donePlan);

      expect(mockTaskService.setDone).toHaveBeenCalledWith('open');
      expect(mockTaskService.setUnDone).toHaveBeenCalledWith('done');
    });
  });
});
