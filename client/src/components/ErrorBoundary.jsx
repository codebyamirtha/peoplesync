import { Component } from 'react';

/**
 * Catches render errors so the app never shows a blank white page.
 * Shows the real error message (helpful when running locally) and a reload button.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[PeopleSync] UI crashed:', error, info?.componentStack);
  }

  componentDidUpdate(prev) {
    // Reset when the route changes (resetKey = pathname)
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunkError = /Failed to fetch dynamically imported module|Loading chunk|Importing a module script failed/i.test(error.message || '');
    return (
      <div style={{ minHeight: this.props.fullPage ? '100vh' : '50vh' }} className="flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-red-600">Something went wrong</p>
          <h1 className="mt-2 text-lg font-semibold text-slate-900">
            {chunkError ? 'A new version of PeopleSync is available' : 'This page couldn’t be displayed'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {chunkError ? 'Reload the page to get the latest version.' : 'Reload the page. If it keeps happening, share the error below with your administrator.'}
          </p>
          {!chunkError && (
            <pre className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-red-700">{String(error.stack || error.message || error)}</pre>
          )}
          <div className="mt-5 flex gap-2">
            <button onClick={() => window.location.reload()} className="h-10 rounded-lg bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Reload page</button>
            <button onClick={() => { try { localStorage.removeItem('peoplesync.token'); sessionStorage.removeItem('peoplesync.token'); } catch { /* ignore */ } window.location.href = import.meta.env.VITE_ROUTER === 'hash' ? '#/login' : '/login'; window.location.reload(); }} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Sign in again</button>
          </div>
        </div>
      </div>
    );
  }
}
