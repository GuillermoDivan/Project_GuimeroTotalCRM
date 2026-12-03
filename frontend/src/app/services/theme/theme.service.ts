import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly storageKey = 'crm-theme';

  readonly isDark = signal(false);

  constructor() {
    const storedTheme =
      typeof localStorage !== 'undefined' ? localStorage.getItem(this.storageKey) : null;
    const systemPrefersDark =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;

    this.setDark(storedTheme === 'dark' || (!storedTheme && systemPrefersDark), false);
  }

  toggle(): void {
    this.setDark(!this.isDark());
  }

  private setDark(dark: boolean, persist = true): void {
    this.isDark.set(dark);
    this.document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';

    if (persist && typeof localStorage !== 'undefined') {
      localStorage.setItem(this.storageKey, dark ? 'dark' : 'light');
    }
  }
}
