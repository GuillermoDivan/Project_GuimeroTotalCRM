import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ClientService } from './client/client-service';
import { CompanyService } from './company/company-service';
import { ContactService } from './contact/contact-service';
import { TaskService } from './task/task-service';
import { UserService } from './users/user-service';

describe('domain HTTP services', () => {
  let http: HttpTestingController;
  let clients: ClientService;
  let companies: CompanyService;
  let contacts: ContactService;
  let tasks: TaskService;
  let users: UserService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ClientService,
        CompanyService,
        ContactService,
        TaskService,
        UserService,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    clients = TestBed.inject(ClientService);
    companies = TestBed.inject(CompanyService);
    contacts = TestBed.inject(ContactService);
    tasks = TestBed.inject(TaskService);
    users = TestBed.inject(UserService);
  });

  afterEach(() => http.verify());

  it('sends the client CRUD requests and maps client options', () => {
    const client = { id: 'c1' } as any;
    clients.createClient({ name: 'Ana' } as any).subscribe();
    let request = http.expectOne('http://localhost:8080/api/clients');
    expect(request.request.method).toBe('POST');
    request.flush(client);

    clients.getClientList(2, 25).subscribe();
    request = http.expectOne(
      (r) => r.url === 'http://localhost:8080/api/clients' && r.params.get('page') === '2'
    );
    expect(request.request.params.get('size')).toBe('25');
    request.flush({ content: [client] });

    clients.searchClients(' ana ', 1, 5).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/clients/search') && r.params.get('query') === ' ana '
    );
    expect(request.request.params.get('page')).toBe('1');
    request.flush({ content: [] });

    clients.getClientOptions().subscribe((result) => expect(result).toEqual([client]));
    request = http.expectOne((r) => r.url.endsWith('/clients') && r.params.get('size') === '1000');
    request.flush({ content: [client] });

    clients.updateClient('c1', {} as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/clients/c1');
    expect(request.request.method).toBe('PUT');
    request.flush(client);

    clients.deleteClient('c1', true).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/clients/c1') && r.params.get('hardDelete') === 'true'
    );
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
  });

  it('sends company CRUD/search requests and maps options', () => {
    const company = { id: 'co1' } as any;
    companies.getCompanyList().subscribe();
    let request = http.expectOne(
      (r) => r.url.endsWith('/companies') && r.params.get('page') === '0'
    );
    request.flush({ content: [company] });
    companies.getCompanyOptions().subscribe((result) => expect(result).toEqual([company]));
    request = http.expectOne(
      (r) => r.url.endsWith('/companies') && r.params.get('size') === '1000'
    );
    request.flush({ content: [company] });
    companies.searchCompanies('acme', 3, 4).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/companies/search') && r.params.get('query') === 'acme'
    );
    request.flush({ content: [] });
    companies.getCompanyById('co1').subscribe();
    request = http.expectOne('http://localhost:8080/api/companies/co1');
    request.flush(company);
    companies.createCompany({ name: 'Acme' } as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/companies');
    expect(request.request.method).toBe('POST');
    request.flush(company);
    const update = { name: 'Acme', cuit: '20123456789', email: 'acme@example.invalid' };
    companies.updateCompany('co1', update).subscribe();
    request = http.expectOne('http://localhost:8080/api/companies/co1');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(update);
    request.flush(company);
    companies.deleteCompany('co1').subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/companies/co1') && r.params.get('hardDelete') === 'false'
    );
    request.flush(null);
  });

  it('sends task CRUD/search requests', () => {
    const task = { id: 't1' } as any;
    tasks.getTasks(1, 20).subscribe();
    let request = http.expectOne((r) => r.url.endsWith('/tasks') && r.params.get('page') === '1');
    expect(request.request.params.get('size')).toBe('20');
    request.flush({ content: [task] });
    tasks.searchTasks('follow up').subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/tasks/search') && r.params.get('query') === 'follow up'
    );
    request.flush({ content: [] });
    tasks.getTaskById('t1').subscribe();
    request = http.expectOne('http://localhost:8080/api/tasks/t1');
    request.flush(task);
    tasks.createTask({ title: 'Task' } as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/tasks');
    request.flush(task);
    tasks.updateTask('t1', {} as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/tasks/t1');
    request.flush(task);
    tasks.deleteTask('t1', true).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/tasks/t1') && r.params.get('hardDelete') === 'true'
    );
    request.flush(null);
  });

  it('chooses user search only for non-blank queries and maps options', () => {
    const user = { id: 'u1' } as any;
    users.getUserList('  ').subscribe();
    let request = http.expectOne((r) => r.url.endsWith('/users') && r.params.get('page') === '0');
    request.flush({ content: [] });
    users.getUserList(' ana ', 2, 6).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/users/search') && r.params.get('query') === 'ana'
    );
    expect(request.request.params.get('size')).toBe('6');
    request.flush({ content: [user] });
    users.getUserOptions().subscribe((result) => expect(result).toEqual([user]));
    request = http.expectOne((r) => r.url.endsWith('/users') && r.params.get('size') === '1000');
    request.flush({ content: [user] });
    users.getUserById('u1').subscribe();
    request = http.expectOne('http://localhost:8080/api/users/u1');
    request.flush(user);
    users.createUser({ username: 'ana' } as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/users');
    request.flush(user);
    users.updateUser('u1', {} as any).subscribe();
    request = http.expectOne('http://localhost:8080/api/users/u1');
    request.flush(user);
    users.softDeleteUser('u1').subscribe();
    request = http.expectOne('http://localhost:8080/api/users/u1');
    request.flush(null);
    users.hardDeleteUser('u1').subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/users/u1') && r.params.get('hardDelete') === 'true'
    );
    request.flush(null);
  });

  it('sends the public contact form and administrative contact queries', () => {
    const contact = { id: 'm1' } as any;
    contacts.createContact({ email: 'a@b.test' } as any).subscribe();
    let request = http.expectOne('http://localhost:8080/api/contact-message');
    expect(request.request.method).toBe('POST');
    request.flush(contact);
    contacts.getContactList(2, 8).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/contact-message') && r.params.get('page') === '2'
    );
    request.flush({ content: [contact] });
    contacts.searchContacts('subject', 1, 4).subscribe();
    request = http.expectOne(
      (r) => r.url.endsWith('/contact-message/search') && r.params.get('query') === 'subject'
    );
    expect(request.request.params.get('size')).toBe('4');
    request.flush({ content: [] });
  });
});
