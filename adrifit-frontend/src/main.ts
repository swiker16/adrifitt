import { bootstrapApplication } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { installViewportDiagnostics } from './app/core/viewport-diagnostics';

registerLocaleData(localeEs, 'es');
installViewportDiagnostics();

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
