import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { ClientForm } from './client/client-form/client-form';
import { TasksForm } from './tasks/tasks-form/tasks-form';
import { CompanyForm } from './company/company-form/company-form';
import { RateLimitService } from '../../services/rate-limit.service';
import { UpdateCompanyRequest } from '../../model/company.model';
import { CreateUserRequest } from '../../model/user.model';

const current = '00000000-0000-4000-8000-000000000001';
const replacement = '00000000-0000-4000-8000-000000000002';
const hidden = '00000000-0000-4000-8000-000000000003';
const active = '00000000-0000-4000-8000-000000000004';
const record = (id: string, enabled = true) => ({
  id,
  enabled,
  name: 'Relacion',
  lastname: 'Actual',
  email: 'r@example.invalid',
});
const client = {
  name: 'Ana',
  lastname: 'Lopez',
  email: 'ana@example.invalid',
  dni: '12345678',
  phone: '1112223333',
  dateOfBirth: '1990-01-02T00:00:00.000+00:00',
  companyId: active,
  responsibleUserId: active,
  status: 'ACTIVE',
  enabled: false,
};
const task = {
  title: 'Tarea',
  description: 'Descripcion',
  dueDate: '2099-01-01',
  assignedUserId: active,
  clientId: active,
  status: 'IN_PROGRESS',
  enabled: false,
};
const relations = [
  {
    type: ClientForm,
    input: 'clientIdInput',
    path: 'clients',
    field: 'companyId',
    options: ['companies', 'users'],
    target: 'companies',
    data: client,
    save: 'submit',
  },
  {
    type: ClientForm,
    input: 'clientIdInput',
    path: 'clients',
    field: 'responsibleUserId',
    options: ['companies', 'users'],
    target: 'users',
    data: client,
    save: 'submit',
  },
  {
    type: TasksForm,
    input: 'taskIdInput',
    path: 'tasks',
    field: 'assignedUserId',
    options: ['users', 'clients'],
    target: 'users',
    data: task,
    save: 'saveTask',
  },
  {
    type: TasksForm,
    input: 'taskIdInput',
    path: 'tasks',
    field: 'clientId',
    options: ['users', 'clients'],
    target: 'clients',
    data: task,
    save: 'saveTask',
  },
];
type Relation = (typeof relations)[number];

function mount(type: Type<any>, input?: string) {
  TestBed.configureTestingModule({
    imports: [type],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: RateLimitService, useValue: { remainingOperation: () => 0 } },
    ],
  });
  const fixture = TestBed.createComponent(type);
  if (input) fixture.componentRef.setInput(input, 'editing');
  fixture.detectChanges();
  return {
    fixture,
    view: fixture.componentInstance as any,
    http: TestBed.inject(HttpTestingController),
  };
}
function list(http: HttpTestingController, path: string, rows: any[]) {
  const request = http.expectOne(
    (req) =>
      req.method === 'GET' && req.url.endsWith('/' + path) && req.params.get('size') === '1000'
  );
  expect(request.request.params.get('page')).toBe('0');
  request.flush({ content: rows, page: 0, size: 1000, totalElements: rows.length, totalPages: 1 });
}
function setup(config: Relation, entityFirst: boolean, rows: any[]) {
  const state = mount(config.type, config.input);
  const entity = () =>
    state.http
      .expectOne((req) => req.url.endsWith(`/${config.path}/editing`))
      .flush({ ...config.data, [config.field]: current });
  const options = () =>
    config.options.forEach((path) =>
      list(state.http, path, path === config.target ? rows : [record(active)])
    );
  if (entityFirst) {
    entity();
    options();
  } else {
    options();
    entity();
  }
  state.fixture.detectChanges();
  const select = state.fixture.nativeElement.querySelector(
    `[formControlName="${config.field}"]`
  ) as HTMLSelectElement;
  const submit = state.fixture.nativeElement.querySelector(
    'button[type="submit"]'
  ) as HTMLButtonElement;
  const choose = (value: string | null) => {
    const option = Array.from(select.options).find((option) =>
      value === null ? option.textContent?.includes('Sin empresa asignada') : option.value === value
    )!;
    expect(option).toBeTruthy();
    expect(option.disabled).toBe(false);
    select.value = option.value;
    select.dispatchEvent(new Event('change'));
    state.fixture.detectChanges();
  };
  const send = () => state.view[config.save]();
  const put = (id: string | null) => {
    send();
    const request = state.http.expectOne(
      (req) => req.method === 'PUT' && req.url.endsWith(`/${config.path}/editing`)
    );
    expect(request.request.body[config.field]).toBe(id);
    expect(request.request.body.enabled).toBe(false);
    request.flush({ ...config.data, [config.field]: id });
  };
  const blocked = () => {
    send();
    state.http.expectNone((req) => req.method === 'PUT');
    expect(submit.disabled).toBe(true);
  };
  return { ...state, select, submit, choose, send, put, blocked };
}

describe('CRM-056 F056-01: real DOM and HTTP services, mocked transport (not API/MySQL)', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });
  for (const config of relations) {
    for (const entityFirst of [true, false]) {
      const order = entityFirst ? 'entity -> options' : 'options -> entity';
      it(`${config.path}.${config.field} ${order}: ADMIN disabled current stays visible, blocks direct PUT, allows replacement`, () => {
        const s = setup(config, entityFirst, [
          record(current, false),
          record(replacement),
          record(hidden, false),
        ]);
        expect(s.view.form.valid).toBe(true); // Presence validity is NOT eligibility.
        expect(s.view.form.controls[config.field].value).toBe(current);
        expect(s.select.selectedOptions[0]?.value).toBe(current);
        expect(s.select.selectedOptions[0]?.disabled).toBe(true);
        expect(s.select.selectedOptions[0]?.textContent).toContain('inhabilitad');
        expect(Array.from(s.select.options).some((option) => option.value === hidden)).toBe(false);
        s.blocked();
        s.choose(replacement);
        expect(s.submit.disabled).toBe(false);
        s.put(replacement);
      });
      it(`${config.path}.${config.field} ${order}: enabled existing relation survives and is sent unchanged`, () => {
        const s = setup(config, entityFirst, [record(current), record(hidden, false)]);
        expect(s.select.selectedOptions[0]?.value).toBe(current);
        expect(s.submit.disabled).toBe(false);
        s.put(current);
      });
      for (const enabled of [true, false])
        it(`${config.path}.${config.field} ${order}: one out-of-page detail enabled=${enabled}`, () => {
          const s = setup(config, entityFirst, [record(replacement)]);
          expect(s.select.selectedOptions[0]?.textContent).toContain('sin verificar');
          s.blocked();
          s.http
            .expectOne((req) => req.url.endsWith(`/${config.target}/${current}`))
            .flush(record(current, enabled));
          s.fixture.detectChanges();
          expect(s.select.selectedOptions[0]?.value).toBe(current);
          expect(s.select.selectedOptions[0]?.disabled).toBe(!enabled);
          if (enabled) s.put(current);
          else {
            s.blocked();
            s.choose(replacement);
            s.put(replacement);
          }
          s.http.expectNone((req) => req.url.endsWith(`/${config.target}/${current}`));
        });
    }
    for (const status of [403, 404, 500, 429])
      it(`${config.path}.${config.field}: denied/failed detail ${status} keeps unverified UUID, no retry/invalid PUT`, () => {
        const s = setup(config, true, [record(replacement)]);
        s.http
          .expectOne((req) => req.url.endsWith(`/${config.target}/${current}`))
          .flush({}, { status, statusText: 'Controlled error' });
        s.fixture.detectChanges();
        expect(s.view.form.controls[config.field].value).toBe(current);
        expect(s.select.selectedOptions[0]?.textContent).toContain('sin verificar');
        expect(s.select.selectedOptions[0]?.textContent).not.toContain('inhabilitad');
        if (status === 429) expect(s.view.serverError()).toBe('');
        else expect(s.view.serverError()).toContain('No se pudo verificar');
        s.http.expectNone((req) => req.url.endsWith(`/${config.target}/${current}`));
        s.blocked();
        s.choose(replacement);
        s.put(replacement);
      });
    it(`${config.path}.${config.field}: late detail never overwrites a replacement and destroy cancels the pending lookup`, () => {
      const s = setup(config, false, [record(replacement)]);
      const detail = s.http.expectOne((req) => req.url.endsWith(`/${config.target}/${current}`));
      s.choose(replacement);
      detail.flush(record(current, false));
      s.fixture.detectChanges();
      expect(s.select.selectedOptions[0]?.value).toBe(replacement);
      s.put(replacement);
      s.fixture.destroy();
      TestBed.resetTestingModule();
      const pending = setup(config, true, [record(replacement)]);
      const cancelled = pending.http.expectOne((req) =>
        req.url.endsWith(`/${config.target}/${current}`)
      );
      pending.fixture.destroy();
      expect(cancelled.cancelled).toBe(true);
    });
  }
  it('company is never silently cleared; explicit null survives a late enabled detail and travels as null', () => {
    const config = relations[0],
      s = setup(config, true, [record(replacement)]);
    const detail = s.http.expectOne((req) => req.url.endsWith(`/companies/${current}`));
    expect(s.view.form.controls.companyId.value).toBe(current);
    s.blocked();
    s.choose(null);
    detail.flush(record(current));
    s.fixture.detectChanges();
    expect(s.view.form.controls.companyId.value).toBeNull();
    s.put(null);
  });
  for (const date of ['1990-01-02', '1990-01-02T00:00:00.000Z', '1990-01-02T23:30:00-03:00'])
    it(`client Date ${date}: calendar input and PUT preserve textual day`, () => {
      const s = mount(ClientForm, 'clientIdInput');
      s.http
        .expectOne((req) => req.url.endsWith('/clients/editing'))
        .flush({ ...client, dateOfBirth: date });
      list(s.http, 'companies', [record(active)]);
      list(s.http, 'users', [record(active)]);
      s.fixture.detectChanges();
      expect(s.fixture.nativeElement.querySelector('[formControlName="dateOfBirth"]').value).toBe(
        '1990-01-02'
      );
      s.view.submit();
      const put = s.http.expectOne((req) => req.method === 'PUT');
      expect(put.request.body.dateOfBirth).toBe('1990-01-02');
      put.flush(client);
    });
  it('company PUT sends required profile, omits enabled (server preservation is tested separately)', () => {
    const s = mount(CompanyForm, 'companyIdInput');
    s.http
      .expectOne((req) => req.url.endsWith('/companies/editing'))
      .flush({
        name: 'Empresa',
        cuit: '20123456789',
        email: 'co@example.invalid',
        phone: null,
        enabled: false,
      });
    s.view.submit();
    const put = s.http.expectOne((req) => req.method === 'PUT');
    expect(put.request.body).toEqual({
      name: 'Empresa',
      cuit: '20123456789',
      email: 'co@example.invalid',
      phone: '',
    });
    put.flush({});
  });
});

describe('CRM-056 LocalDate and effective PENDING creation', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });
  for (const edit of [false, true])
    it(`${edit ? 'edit' : 'create'}: yesterday/today/tomorrow, active vs terminal statuses, actual POST/PUT`, () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2030, 0, 2, 0, 30));
      const s = mount(TasksForm, edit ? 'taskIdInput' : undefined);
      if (edit) s.http.expectOne((req) => req.url.endsWith('/tasks/editing')).flush(task);
      list(s.http, 'users', [record(active)]);
      list(s.http, 'clients', [record(active)]);
      s.view.form.patchValue({ ...task });
      s.fixture.detectChanges();
      const selector = s.fixture.nativeElement.querySelector(
        '[formControlName="status"]'
      ) as HTMLSelectElement | null;
      expect(!!selector).toBe(edit);
      if (edit)
        expect(Array.from(selector!.options).map((option) => option.value)).toEqual([
          'PENDING',
          'IN_PROGRESS',
          'DONE',
          'CANCELLED',
        ]);
      for (const status of ['PENDING', 'IN_PROGRESS', 'DONE', 'CANCELLED']) {
        s.view.form.controls.status.setValue(status);
        for (const [date, past] of [
          ['2030-01-01', true],
          ['2030-01-02', false],
          ['2030-01-03', false],
        ] as const) {
          s.view.form.controls.dueDate.setValue(date);
          expect(s.view.form.controls.dueDate.hasError('minDate')).toBe(
            past && (!edit || status === 'PENDING' || status === 'IN_PROGRESS')
          );
        }
      }
      s.view.form.controls.dueDate.setValue('2030-01-02');
      s.view.saveTask();
      const write = s.http.expectOne((req) => req.method === (edit ? 'PUT' : 'POST'));
      expect(write.request.body.dueDate).toBe('2030-01-02');
      if (edit) {
        expect(write.request.body.status).toBe('CANCELLED');
        expect(write.request.body.enabled).toBe(false);
      } else {
        expect(write.request.body).not.toHaveProperty('status');
        expect(write.request.body).not.toHaveProperty('enabled');
      }
      write.flush(task);
    });
});

// Compile-time regression: these directives must remain errors, while optional enabled stays optional.
const companyUpdate: UpdateCompanyRequest = {
  name: 'Empresa',
  cuit: '20123456789',
  email: 'co@example.invalid',
};
// @ts-expect-error PUT profile fields cannot be omitted.
const missingCompanyProfile: UpdateCompanyRequest = { phone: '' };
// @ts-expect-error Both user creation entry points require password in this shared model.
const missingPassword: CreateUserRequest = {
  name: 'Ana',
  lastname: 'Lopez',
  username: 'ana',
  email: 'ana@example.invalid',
};
void companyUpdate;
void missingCompanyProfile;
void missingPassword;
