import { Routes } from '@angular/router';
import { Orb } from './components/orb/orb';
import { MicroAppHost } from './components/micro-apps/micro-app-host/micro-app-host';

export const routes: Routes = [
  {
    path: '',
    component: Orb,
  },
  {
    path: 'app/:id',
    component: MicroAppHost,
  },
  {
    path: '**',
    redirectTo: '',
  },
];
