import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { CompanyListView } from './company-list-view';

describe('CompanyListView', () => {
  let component: CompanyListView;
  let fixture: ComponentFixture<CompanyListView>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CompanyListView],
      providers: [provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(CompanyListView);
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
