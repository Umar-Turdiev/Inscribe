import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-dock',
  imports: [RouterLink],
  templateUrl: './dock.html',
  styleUrl: './dock.scss',
})
export class Dock {
  protected readonly microApps = [
    { id: 'demo-security', title: 'Security Pulse', icon: 'SP' },
    { id: 'demo-review', title: 'Weekly Review', icon: 'WR' },
    { id: 'demo-issues', title: 'Issue Summary', icon: 'IS' },
    { id: 'demo-workout', title: 'Workout Day', icon: 'WD' },
    { id: 'demo-risks', title: 'Risk Radar', icon: 'RR' },
  ];

  protected readonly tileCount = this.microApps.length + 1;
}
