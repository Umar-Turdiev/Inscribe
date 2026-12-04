import { Routes } from '@angular/router';
import { isDevMode } from '@angular/core';
import { Home } from './components/home/home';
import { MicroAppHost } from './components/micro-apps/micro-app-host/micro-app-host';
import { UiRuntimeTestPage } from './components/ui-runtime/test-page/ui-runtime-test-page';
import { Shell } from './components/shell/shell';

const shellRoutes: Routes = [
  {
    path: 'controls',
    loadComponent: () => import('./components/controls-gallery/controls-gallery').then((module) => module.ControlsGallery),
  },
  {
    path: '',
    component: Home,
  },
  {
    path: 'app/:id',
    component: MicroAppHost,
  },
  {
    path: 'runtime-lab',
    component: UiRuntimeTestPage,
  },
  {
    path: 'code-runtime-lab',
    canMatch: [() => isDevMode()],
    loadComponent: () => import('./testing/code-runtime-lab').then((module) => module.CodeRuntimeLab),
  },
  {
    path: '**',
    redirectTo: '',
  },
];

export const routes: Routes = [
  {
    path: 'indicators',
    title: 'Indicators',
    loadComponent: () => import('./components/indicators/indicators').then(module => module.IndicatorsPage),
  },
  {
    path: 'widgets',
    title: 'Widgets',
    loadComponent: () => import('./components/widget-showcase/widget-showcase').then(module => module.WidgetShowcase),
  },
  { path: '', component: Shell, title: 'Inscribe', children: shellRoutes },
];
