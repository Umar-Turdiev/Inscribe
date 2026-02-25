import { Component, DestroyRef, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs/operators';
import { Sidebar } from '../sidebar/sidebar';
import { Dock } from '../dock/dock';

@Component({
  selector: 'app-shell',
  imports: [Sidebar, Dock, RouterOutlet],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly isRuntime = signal(false);
  readonly isDockEditing = signal(false);

  constructor() {
    this.isRuntime.set(this.router.url.startsWith('/app/'));

    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.isRuntime.set(this.router.url.startsWith('/app/'));
      });
  }

  onDockEditModeChange(isEditing: boolean): void {
    this.isDockEditing.set(isEditing);
  }
}
