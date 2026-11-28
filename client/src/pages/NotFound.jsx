import { Link } from 'react-router-dom';
import { ShieldOff, Compass } from 'lucide-react';
import { Button } from '../components/ui/index.js';

export default function NotFound({ forbidden }) {
  const Icon = forbidden ? ShieldOff : Compass;
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><Icon className="h-6 w-6" /></div>
      <p className="text-xs font-semibold uppercase tracking-wider text-navy-500">{forbidden ? '403 — Access restricted' : '404 — Page not found'}</p>
      <h1 className="mt-2 text-2xl font-semibold">{forbidden ? 'You don’t have access to this page' : 'We couldn’t find that page'}</h1>
      <p className="mt-2 max-w-md text-sm text-slate-500">{forbidden ? 'Your role doesn’t include permission for this module. Contact your HR administrator if you need access.' : 'The link may be broken or the page may have moved.'}</p>
      <Link to="/" className="mt-6"><Button>Back to dashboard</Button></Link>
    </div>
  );
}
