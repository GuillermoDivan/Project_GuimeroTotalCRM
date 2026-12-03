import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { TasksView } from './tasks-view';

describe('TasksView', () => {
  let component: TasksView;
  let fixture: ComponentFixture<TasksView>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TasksView],
      providers: [provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(TasksView);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 120));
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach((request) =>
        request.flush({ content: [], totalElements: 0, totalPages: 0, number: 0, size: 10 })
      );
    await fixture.whenStable();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
