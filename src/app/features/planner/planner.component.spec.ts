import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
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
import { TaskArchiveOrchestratorService } from '../tasks/task-archive-orchestrator.service';
import { selectAllTasks } from '../tasks/store/task.selectors';
import { Task } from '../tasks/task.model';

describe('PlannerComponent', () => {
  let fixture: ComponentFixture<PlannerComponent>;
  let component: PlannerComponent;
  let mockPlannerService: jasmine.SpyObj<PlannerService>;
  let mockDateService: jasmine.SpyObj<DateService>;
  let mockLayoutService: { isXs: ReturnType<typeof signal<boolean>> };
  let days$: BehaviorSubject<PlannerDay[]>;
  let todayDateStr$: BehaviorSubject<string>;
  let mockTaskArchive: jasmine.SpyObj<TaskArchiveOrchestratorService>;
  let mockMatDialog: jasmine.SpyObj<MatDialog>;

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
    mockTaskArchive = jasmine.createSpyObj('TaskArchiveOrchestratorService', [
      'getArchivedTasks',
    ]);
    mockTaskArchive.getArchivedTasks.and.resolveTo([]);
    mockMatDialog = jasmine.createSpyObj('MatDialog', ['open']);

    await TestBed.configureTestingModule({
      imports: [PlannerComponent],
      providers: [
        { provide: PlannerService, useValue: mockPlannerService },
        { provide: DateService, useValue: mockDateService },
        { provide: LayoutService, useValue: mockLayoutService },
        { provide: GlobalTrackingIntervalService, useValue: { todayDateStr$ } },
        { provide: TaskArchiveOrchestratorService, useValue: mockTaskArchive },
        { provide: MatDialog, useValue: mockMatDialog },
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

  describe('history', () => {
    const makeDoneTask = (id: string, title: string, doneOn: number): Task =>
      ({
        id,
        title,
        isDone: true,
        doneOn,
        timeSpent: 1800000,
      }) as Task;

    it('keeps completed active and archived tasks, newest first', async () => {
      const activeDone = makeDoneTask('active-done', '今天完成', 1798620000000);
      const archivedDone = makeDoneTask('archived-done', '历史完成', 1798530000000);
      TestBed.inject(MockStore).overrideSelector(selectAllTasks, [
        activeDone,
        {
          id: 'active-open',
          title: '未完成',
          isDone: false,
        } as Task,
      ]);
      TestBed.inject(MockStore).refreshState();
      mockTaskArchive.getArchivedTasks.and.resolveTo([archivedDone]);
      fixture.detectChanges();
      await component.reloadHistory();

      const groups = component.historyGroups();

      expect(component.historyCount()).toBe(2);
      expect(groups.length).toBe(2);
      expect(groups[0].items[0].task.id).toBe('active-done');
      expect(groups[1].items[0].task.id).toBe('archived-done');
      expect(groups[0].items[0].meta).toContain('30 分钟');
    });

    it('groups tasks completed on the same day', () => {
      const first = makeDoneTask('a', 'A', 1798620000000);
      const second = makeDoneTask('b', 'B', 1798623600000);
      TestBed.inject(MockStore).overrideSelector(selectAllTasks, [first, second]);
      TestBed.inject(MockStore).refreshState();
      fixture.detectChanges();

      const groups = component.historyGroups();

      expect(groups.length).toBe(1);
      expect(groups[0].items.map((item) => item.task.id)).toEqual(['b', 'a']);
    });
  });
});
