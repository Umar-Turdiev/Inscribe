import { Routes } from '@angular/router';
import { Shell } from './components/shell/shell';

export const routes: Routes = [
  {
    path: '',
    component: Shell,
  },
  {
    path: 'app/:id',
    component: Shell,
  },
];
