import { Directive, effect, inject, input, TemplateRef, ViewContainerRef } from '@angular/core';
import { AuthService } from '../../services/auth/auth.service';

@Directive({
  selector: '[appHasRole]',
})
export class HasRoleDirective {
  readonly requiredRole = input.required<string>({ alias: 'appHasRole' });
  private readonly auth = inject(AuthService);
  private hasView = false;

  constructor(
    private templateRef: TemplateRef<any>,
    private viewContainer: ViewContainerRef
  ) {
    effect(() => {
      const permitted = this.auth.role() === this.requiredRole();
      if (permitted === this.hasView) return;

      if (permitted) {
        this.viewContainer.createEmbeddedView(this.templateRef);
      } else {
        this.viewContainer.clear();
      }
      this.hasView = permitted;
    });
  }
}
