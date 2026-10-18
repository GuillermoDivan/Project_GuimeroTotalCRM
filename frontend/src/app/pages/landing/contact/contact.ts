import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { Toast } from '../../../shared/toast/toast';
import { ContactService } from '../../../services/contact/contact-service';
import { CreateContactRequest } from '../../../model/contact.model';
import { finalize } from 'rxjs';
import { RateLimitService } from '../../../services/rate-limit.service';

@Component({
  selector: 'app-contact',
  imports: [CommonModule, FormsModule, Toast],
  templateUrl: './contact.html',
  styleUrl: './contact.css',
})
export class Contact {
  readonly limits = inject(RateLimitService);
  private contactService = inject(ContactService);

  formData: CreateContactRequest = {
    name: '',
    email: '',
    company: '',
    subject: '',
    message: ''
  };

  isSubmitting = signal(false);
  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error' | 'info'>('success');

  showToast(message: string, type: 'success' | 'error' | 'info') {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);
    setTimeout(() => this.toastOpen.set(false), 4000);
  }

  handleSubmit(f: NgForm) {
    if (this.limits.remainingOperation('contact')) return;
    if (!f.valid || this.isSubmitting()) {
      return;
    }

    this.isSubmitting.set(true);
    const data: CreateContactRequest = {
      name: this.formData.name.trim(),
      email: this.formData.email,
      company: this.formData.company?.trim() || undefined,
      subject: this.formData.subject.trim(),
      message: this.formData.message.trim(),
    };

    this.contactService
      .createContact(data)
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: () => {
          this.showToast(
            '¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.',
            'success'
          );
          f.resetForm();
        },
        error: (error) => {
          if (error.status === 429) return;
          console.error('No se pudo enviar el mensaje de contacto.');
          this.showToast(
            'No se pudo enviar el mensaje. Intentá nuevamente más tarde.',
            'error'
          );
        },
      });
  }
}
