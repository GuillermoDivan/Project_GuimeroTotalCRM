import { Injectable, signal } from '@angular/core';

/** Shared 429 notification owner; rendering reuses the existing Toast component. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly message = signal('');
  readonly isOpen = signal(false);
  info(message: string): void {
    this.message.set(message);
    this.isOpen.set(true);
  }
  close(): void {
    this.isOpen.set(false);
  }
}
