/**
 * Main entry point for the ChemPal application.
 * This file initializes the React application and renders the root component.
 *
 * The application is wrapped in React's StrictMode for additional development checks
 * and rendered into the DOM element with id "root".
 *
 * @module Main
 *
 * @example
 * ```tsx
 * // The entry point renders the App component wrapped in StrictMode
 * createRoot(document.getElementById("root")!).render(
 *   <StrictMode>
 *     <App />
 *   </StrictMode>
 * );
 * ```
 * @source
 */
//import 'react-material-symbols/rounded';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { showCrashReport } from './components/crashReport';
import { trackRenderError } from './helpers/analytics';
import { formatErrorChain, installErrorCapture, recordError } from './helpers/errorBuffer';
import { i18n } from './helpers/i18n';
import { initRemoteLogs } from './helpers/remoteLogs';
import './main.scss';
import { isTabView } from './utils/displayContext';
import { IS_DEV_BUILD } from './utils/isDevBuild';
import { initThemeAwareToolbarIcon } from './utils/themeIcon';
import { startStatsRecording } from './utils/SupplierStatsStore';
import { Logger } from '@/utils/Logger';
import { getErrorMessage } from '@/helpers/exceptions';

const logger = new Logger('main');

// Capture uncaught errors and unhandled rejections into the shared ring buffer,
// so a later bug report can include recent exceptions.
installErrorCapture();

// Count what suppliers do during searches made here (the service worker never starts this).
startStatsRecording();

// Expose chemistry helpers on window.chempal for manual console testing. Dynamically imported and
// gated by IS_DEV_BUILD so it (and its dependencies) are tree-shaken out of production builds.
if (IS_DEV_BUILD) {
  void (async () => {
    const { exposeDebugApi } = await import('./utils/debugConsole');
    exposeDebugApi();
  })();
}

(async () => {
  document.title = i18n('app_title');

  // Match the toolbar icon to the browser's light/dark scheme (no-ops off-extension).
  initThemeAwareToolbarIcon();

  // Tag the document so CSS can drop the popup's fixed dimensions and fill the
  // window when the extension is opened in a full browser tab. Done pre-render
  // to avoid a resize flash.
  if (isTabView()) {
    document.body.classList.add('view-tab');
  }

  createRoot(document.getElementById('root')!, {
    onUncaughtError: (error, errorInfo) => {
      logger.fatal(`Uncaught error: ${getErrorMessage(error)}`, { error, errorInfo });
      void recordError({
        source: 'react',
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? formatErrorChain(error) : undefined,
        componentStack: errorInfo.componentStack,
      });
      // Report to PostHog (fatal: it escaped every boundary).
      void trackRenderError(error, { fatal: 1 }, errorInfo.componentStack);
      // The error escaped every React boundary, so the app tree is gone. Surface
      // a non-React report path that doesn't depend on the crashed React runtime.
      void showCrashReport(error, {
        action: 'uncaught render error',
        componentStack: errorInfo.componentStack,
      });
    },
    onCaughtError: (error, errorInfo) => {
      logger.error(`Caught error: ${getErrorMessage(error)}`, { error, errorInfo });
      void recordError({
        source: 'react',
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? formatErrorChain(error) : undefined,
        componentStack: errorInfo.componentStack,
      });
    },
  }).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );

  // After first render: forward Logger output to PostHog Logs (respects the usage-sharing opt-out).
  void initRemoteLogs();
})();
