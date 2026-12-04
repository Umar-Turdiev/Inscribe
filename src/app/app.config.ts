import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, withViewTransitions } from '@angular/router';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    provideRouter(routes, withViewTransitions({
      onViewTransitionCreated: ({ transition, from, to }) => {
        if (['indicators','widgets'].includes(to.firstChild?.routeConfig?.path ?? '') ||
            (from.firstChild?.firstChild?.routeConfig?.path === 'controls' &&
             to.firstChild?.firstChild?.routeConfig?.path === 'controls')) {
          transition.skipTransition();
        }
      },
    })),
  ],
};
