import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { ClientListView } from './client-list-view';

describe('ClientListView', () => {
  let component: ClientListView;
  let fixture: ComponentFixture<ClientListView>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ClientListView],
      providers: [provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(ClientListView);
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
