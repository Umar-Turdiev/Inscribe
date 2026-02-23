import { Component } from '@angular/core';

@Component({
  selector: 'app-sidebar',
  imports: [],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  protected readonly skeletonWidths = ['44%', '61%', '52%', '44%', '86%', '77%', '44%', '69%', '61%'];

  protected readonly quickActions = ['New Intent', 'Build App'];
}
