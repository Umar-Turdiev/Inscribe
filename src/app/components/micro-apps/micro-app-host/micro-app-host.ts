import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UiRuntimeShell } from '../../ui-runtime/shell/ui-runtime-shell';
import { MicroAppRegistryService } from '../../../services/core/micro-app-registry';
import { UINode } from '../../../models/ui-node';

@Component({
  selector: 'app-micro-app-host',
  imports: [UiRuntimeShell],
  templateUrl: './micro-app-host.html',
  styleUrl: './micro-app-host.scss',
})
export class MicroAppHost {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly registry = inject(MicroAppRegistryService);

  readonly appId = signal<string | null>(null);
  readonly appTitle = signal<string>('Micro App');
  readonly layout = signal<UINode | null>(null);
  readonly runtimeId = computed(() =>
    this.appId() ? this.registry.runtimeIdFor(this.appId() as string) : 'micro-app:unknown',
  );

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      this.appId.set(id);
      if (!id) {
        this.layout.set(null);
        return;
      }

      const app = this.registry.getApp(id);
      const layout = this.registry.getLayout(id);
      this.appTitle.set(app?.title ?? 'Micro App');
      this.layout.set(layout);
    });

    effect(() => {
      this.registry.revision();
      const id = this.appId();
      if (!id) {
        return;
      }
      const app = this.registry.getApp(id);
      const layout = this.registry.getLayout(id);
      this.appTitle.set(app?.title ?? 'Micro App');
      this.layout.set(layout);
    });
  }

  protected goHome(): void {
    void this.router.navigate(['/']);
  }
}
