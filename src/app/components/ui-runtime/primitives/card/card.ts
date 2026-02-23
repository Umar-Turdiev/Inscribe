import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-card',
  imports: [],
  templateUrl: './card.html',
  styleUrl: './card.scss',
})
export class Card {
  @Input() title = '';
  @Input() padding = 12;
  @Input() grow = false;
  @Input() tone: 'neutral' | 'orange' | 'blue' | 'teal' | 'violet' | 'rose' = 'neutral';
  @Input() fill: 'solid' | 'soft' | 'gradient-sun' | 'gradient-ocean' | 'gradient-mint' | 'gradient-dusk' =
    'soft';
}
