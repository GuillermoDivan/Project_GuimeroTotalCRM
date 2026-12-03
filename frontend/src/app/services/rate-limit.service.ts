import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { environment } from '../../environments/environment.development';
import { ToastService } from '../shared/toast/toast.service';

export function retryAfterDeadline(header: string | null, now: number): number | null {
  if (header === null) return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    // Bound arithmetic, not the wait. No timers are scheduled for this deadline.
    if (!Number.isFinite(seconds)) return null;
    return Math.min(
      Number.MAX_SAFE_INTEGER,
      now + Math.min(seconds * 1000, Number.MAX_SAFE_INTEGER - now)
    );
  }
  // HTTP dates only: Date.parse alone also accepts ambiguous numeric strings.
  const imf =
    /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
  const obsolete =
    /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
  const asctime =
    /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?: [1-9]|[0-3]\d) \d{2}:\d{2}:\d{2} \d{4}$/;
  if (!imf.test(value) && !obsolete.test(value) && !asctime.test(value)) return null;
  const date = Date.parse(asctime.test(value) ? `${value} GMT` : value);
  if (!Number.isFinite(date)) return null;
  const parsed = new Date(date);
  const canonical = parsed.toUTCString();
  const pieces = canonical.split(' ');
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const legacy = `${dayNames[parsed.getUTCDay()]}, ${pieces[1]}-${pieces[2]}-${pieces[3].slice(-2)} ${pieces[4]} GMT`;
  const asc = `${pieces[0].slice(0, 3)} ${pieces[2]} ${String(parsed.getUTCDate()).padStart(2, ' ')} ${pieces[4]} ${pieces[3]}`;
  return [canonical, legacy, asc].includes(value) ? Math.max(now, date) : null;
}

@Injectable({ providedIn: 'root' })
export class RateLimitService {
  private readonly toast = inject(ToastService);
  private readonly deadlines = new Map<string, number>();
  private readonly handled = new WeakSet<HttpErrorResponse>();
  private readonly tick = signal(0);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.timer !== undefined) clearTimeout(this.timer);
    });
  }

  remainingOperation(key: string): number {
    this.tick();
    const now = Date.now();
    for (const [operation, deadline] of this.deadlines)
      if (deadline <= now) this.deadlines.delete(operation);
    return Math.max(0, Math.ceil(((this.deadlines.get(key) ?? now) - now) / 1000));
  }

  private updateClock(): void {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.tick.update((value) => value + 1);
      this.remainingOperation(''); // Reclaim expired entries even without requests.
      if (this.deadlines.size) this.updateClock();
      else this.toast.close();
    }, 1000); // Fixed small UI timer, never a timer containing the server's potentially huge wait.
  }

  operation(method: string, url: string): string | null {
    const base = new URL(environment.apiUrl);
    const target = new URL(url, base);
    if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname + '/'))
      return null;
    const path = target.pathname.slice(base.pathname.length).replace(/\/+$/, '');
    const publicOperations = [
      'login',
      'register',
      'refresh',
      'logout',
      'verify-email',
      'resend-verification',
    ];
    if (method === 'POST' && publicOperations.some((operation) => path === '/auth/' + operation))
      return path.slice(1);
    if (method === 'POST' && path === '/contact-message') return 'contact';
    if (method === 'POST' && path === '/users') return 'admin-user-create';
    if (!/^\/(clients|companies|tasks|users|contact-message)(\/[^/]+)?$/.test(path)) return null;
    const resource = path.split('/')[1];
    if (method === 'GET')
      return `${resource}/${path.split('/').length === 2 || path.endsWith('/search') ? 'search' : 'read'}`;
    if (method === 'POST') return `${resource}/create`;
    if (method === 'PUT') return `${resource}/update`;
    if (method === 'DELETE') return `${resource}/delete`;
    return null;
  }

  remaining(method: string, url: string): number {
    const key = this.operation(method, url);
    return key ? this.remainingOperation(key) : 0;
  }

  blocked(method: string, url: string): HttpErrorResponse | null {
    const seconds = this.remaining(method, url);
    if (!seconds) return null;
    const error = new HttpErrorResponse({
      status: 429,
      statusText: 'Too Many Requests',
      url,
      headers: new HttpHeaders({ 'Retry-After': String(seconds) }),
      error: {
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Esperá antes de volver a intentar.',
        errors: {},
      },
    });
    this.handled.add(error); // Local blocking must not extend the original deadline through ceil rounding.
    this.toast.info(
      `Demasiadas solicitudes. Esperá ${seconds} segundos antes de volver a intentar manualmente.`
    );
    return error;
  }

  notify(method: string, url: string, error: HttpErrorResponse): void {
    const key = this.operation(method, url);
    if (!key || error.status !== 429 || this.handled.has(error)) return;
    this.handled.add(error);
    const deadline = retryAfterDeadline(error.headers.get('Retry-After'), Date.now());
    if (deadline !== null && deadline > Date.now())
      this.deadlines.set(key, Math.max(this.deadlines.get(key) ?? 0, deadline));
    this.tick.update((value) => value + 1);
    if (this.deadlines.size) this.updateClock();
    const seconds = this.remaining(method, url);
    this.toast.info(
      seconds > 0
        ? `Demasiadas solicitudes. Esperá ${seconds} segundos antes de volver a intentar manualmente.`
        : 'Demasiadas solicitudes. Esperá antes de volver a intentar manualmente.'
    );
  }
}
