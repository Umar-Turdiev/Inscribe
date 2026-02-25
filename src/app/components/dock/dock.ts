import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';

@Component({
  selector: 'app-dock',
  imports: [RouterLink],
  templateUrl: './dock.html',
  styleUrl: './dock.scss',
})
export class Dock {
  private readonly registry = inject(MicroAppRegistryService);
  protected readonly microApps = this.registry.apps;
  protected readonly tileCount = computed(() => this.microApps().length + 1);
}
