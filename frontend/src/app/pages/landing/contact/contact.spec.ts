import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgForm } from '@angular/forms';

import { Contact } from './contact';
import { ContactService } from '../../../services/contact/contact-service';

describe('Contact', () => {
  let component: Contact;
  let fixture: ComponentFixture<Contact>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Contact],
      providers: [{ provide: ContactService, useValue: { createContact: vi.fn() } }],
    }).compileComponents();

    fixture = TestBed.createComponent(Contact);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('accepts an email containing uppercase characters', () => {
    fixture.detectChanges();

    const emailInput = fixture.nativeElement.querySelector('#email') as HTMLInputElement;
    emailInput.value = 'Ana.Lopez@Empresa.COM';
    emailInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = fixture.debugElement.query(By.css('form')).injector.get(NgForm);
    expect(form.controls['email'].valid).toBe(true);
    expect(form.controls['email'].errors?.['pattern']).toBeUndefined();
  });

  it('rejects whitespace-only required fields', () => {
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector('#name') as HTMLInputElement;
    nameInput.value = '   ';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = fixture.debugElement.query(By.css('form')).injector.get(NgForm);
    expect(form.controls['name'].invalid).toBe(true);
  });
});
