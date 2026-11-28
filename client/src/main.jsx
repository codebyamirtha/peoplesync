import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import './index.css';

// Static hosting (VS Code Go Live) has no server rewrites, so use #/ URLs there
const Router = import.meta.env.VITE_ROUTER === 'hash' ? HashRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary fullPage>
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <App />
        <Toaster position="top-right" toastOptions={{
          duration: 3500,
          style: { fontSize: '13.5px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 12px 32px -8px rgba(16,24,40,.18)', color: '#1e293b', padding: '10px 14px' },
          success: { iconTheme: { primary: '#059669', secondary: '#fff' } },
          error: { iconTheme: { primary: '#dc2626', secondary: '#fff' }, duration: 5000 },
        }} />
      </AuthProvider>
    </Router>
    </ErrorBoundary>
  </React.StrictMode>,
);
