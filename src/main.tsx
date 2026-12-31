import React from 'react';
import ReactDOM from 'react-dom/client';
import { WorkspaceProvider } from './store/WorkspaceContext';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import App from './App';
//if dont want sound delete the below thing ans sound file from plugin
import './index.css';
import './styles/apxio-micro-ux.css';
import { UiSoundPlugin } from './plugins/UiSoundPlugin';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary moduleName="Application Root">
      <WorkspaceProvider>
        <App />
        <UiSoundPlugin />
      </WorkspaceProvider>
    </ErrorBoundary>
  </React.StrictMode>
);