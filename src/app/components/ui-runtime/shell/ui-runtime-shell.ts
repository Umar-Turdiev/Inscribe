import { Component, DestroyRef, Input, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UINode } from '../../../models/ui-node';
import { UiEventsService } from '../../../services/core/ui-events.service';
import { NodeRenderer } from '../node/node';

@Component({
  selector: 'app-ui-runtime-shell',
  imports: [NodeRenderer],
  templateUrl: './ui-runtime-shell.html',
  styleUrl: './ui-runtime-shell.scss',
})
export class UiRuntimeShell implements OnInit {
  private readonly uiEvents = inject(UiEventsService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() layout!: UINode;

  ngOnInit(): void {
    this.uiEvents.events$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        console.log('[UI Runtime Event]', event);
      });
  }
}
