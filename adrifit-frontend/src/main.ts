import { bootstrapApplication } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { fixIosStandaloneViewport } from './app/core/pwa/ios-viewport-fix';

registerLocaleData(localeEs, 'es');
fixIosStandaloneViewport();

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
