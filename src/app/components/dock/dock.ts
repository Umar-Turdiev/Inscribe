import {
  CdkDrag,
  CdkDragDrop,
  CdkDragEnd,
  CdkDragStart,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { Component, computed, inject, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { RouterLink } from '@angular/router';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { MicroAppRecord } from '../../models/micro-app';

@Component({
  selector: 'app-dock',
  imports: [CdkDropList, CdkDrag, RouterLink],
  templateUrl: './dock.html',
  styleUrl: './dock.scss',
})
export class Dock {
  private readonly registry = inject(MicroAppRegistryService);
  private readonly router = inject(Router);
  readonly editModeChange = output<boolean>();

  protected readonly isEditMode = signal(false);
  protected readonly isDragging = signal(false);
  protected readonly isSettling = signal(false);
  protected readonly removingIds = signal<Set<string>>(new Set<string>());
  protected readonly microApps = this.registry.apps;
  protected readonly tileCount = computed(() => this.microApps().length + (this.isEditMode() ? 1 : 2));

  protected toggleEditMode(): void {
    const next = !this.isEditMode();
    this.isEditMode.set(next);
    this.editModeChange.emit(next);
  }

  protected openApp(app: MicroAppRecord): void {
    if (this.isEditMode() || this.removingIds().has(app.id)) {
      return;
    }
    void this.router.navigate(['/app', app.id]);
  }

  protected onDrop(event: CdkDragDrop<MicroAppRecord[]>): void {
    if (!this.isEditMode()) {
      return;
    }
    if (event.previousIndex === event.currentIndex) {
      this.isSettling.set(false);
      return;
    }

    const apps = [...event.container.data];
    moveItemInArray(apps, event.previousIndex, event.currentIndex);
    this.registry.reorderApps(apps.map((app) => app.id));
    this.isSettling.set(true);
    window.setTimeout(() => this.isSettling.set(false), 320);
  }

  protected onDragStarted(_: CdkDragStart): void {
    this.isDragging.set(true);
    this.isSettling.set(false);
  }

  protected onDragEnded(_: CdkDragEnd): void {
    this.isDragging.set(false);
  }

  protected removeApp(app: MicroAppRecord, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.removingIds().has(app.id)) {
      return;
    }
    this.removingIds.update((current) => {
      const next = new Set(current);
      next.add(app.id);
      return next;
    });

    window.setTimeout(async () => {
      try {
        await this.registry.deleteApp(app.id);
        if (this.router.url === `/app/${app.id}`) void this.router.navigate(['/']);
      } catch {
        window.alert('Could not remove this app. Please try again.');
      } finally {
        this.removingIds.update((current) => {
          const next = new Set(current);
          next.delete(app.id);
          return next;
        });
      }
    }, 240);
  }
}
