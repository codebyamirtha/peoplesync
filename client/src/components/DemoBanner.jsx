import { useState } from 'react';
import { Info, RotateCcw } from 'lucide-react';
import { isDemo, resetDemoData } from '../api/client.js';
import { ConfirmDialog } from './ui/index.js';

/** Thin notice shown only in demo mode (Go Live build). */
export default function DemoBanner() {
  const [confirm, setConfirm] = useState(false);
  if (!isDemo) return null;
  const reset = async () => { await resetDemoData(); window.location.hash = '#/login'; window.location.reload(); };
  return (
    <>
      <div className="flex items-center justify-center gap-2 border-b border-navy-100 bg-navy-50 px-4 py-1.5 text-xs text-navy-800">
        <Info className="h-3.5 w-3.5 shrink-0" />
        <span><b>Demo mode</b>: data is saved in this browser only.</span>
        <button onClick={() => setConfirm(true)} className="ml-1 inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-navy-950"><RotateCcw className="h-3 w-3" />Reset demo data</button>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={reset} variant="primary" confirmLabel="Reset data"
        title="Reset demo data?" message="All changes you made (new employees, attendance, requests) will be cleared and the demo company will be recreated. You’ll be signed out." />
    </>
  );
}
