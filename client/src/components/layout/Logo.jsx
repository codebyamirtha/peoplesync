export default function Logo({ collapsed = false, className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#1f3554" />
        <circle cx="12" cy="12" r="4" fill="#fff" />
        <circle cx="20" cy="20" r="4" fill="#9fb3cd" />
        <path d="M12 16v4a4 4 0 0 0 4 4M20 16v-4a4 4 0 0 0-4-4" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
      {!collapsed && (
        <div className="leading-tight">
          <p className="text-[15px] font-semibold tracking-tight text-slate-900">PeopleSync</p>
          <p className="text-[11px] font-medium text-slate-500">HR & Attendance</p>
        </div>
      )}
    </div>
  );
}
