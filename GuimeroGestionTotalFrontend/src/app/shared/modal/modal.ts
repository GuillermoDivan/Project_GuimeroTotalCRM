import { CommonModule, DOCUMENT } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { Component, HostListener, effect, inject, input, output } from '@angular/core';

@Component({
  selector: 'app-modal',
  imports: [CommonModule, A11yModule],
  templateUrl: './modal.html',
  styleUrl: './modal.css',
})
export class Modal {
  title = input<string>('Información');
  size = input<'sm' | 'md' | 'lg'>('md');
  isOpen = input<boolean>(false);

  close = output<void>();

  private static nextId = 0;
  readonly titleId = `app-modal-title-${Modal.nextId++}`;

  private readonly document = inject(DOCUMENT);
  private wasOpen = false;
  private returnFocusElement: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const open = this.isOpen();

      if (open && !this.wasOpen) {
        const activeElement = this.document.activeElement;
        this.returnFocusElement = activeElement && 'focus' in activeElement
          ? activeElement as HTMLElement
          : null;
      }

      if (!open && this.wasOpen) {
        const element = this.returnFocusElement;
        this.returnFocusElement = null;

        queueMicrotask(() => {
          if (element?.isConnected) {
            element.focus();
          }
        });
      }

      this.wasOpen = open;
    });
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: KeyboardEvent): void {
    if (!this.isOpen()) {
      return;
    }

    event.preventDefault();
    this.onClose();
  }

  onClose() {
    this.close.emit();
  }
}
