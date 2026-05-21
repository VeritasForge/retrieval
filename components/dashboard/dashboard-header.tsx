import { formatDate, today } from "@/lib/utils";

export function DashboardHeader() {
  return (
    <div className="mb-6 flex items-end justify-between border-b border-primary/20 pb-3">
      <div>
        <p className="text-[0.65rem] uppercase tracking-[0.4em] text-muted-foreground">
          ▸ session // garden
        </p>
        <h1 className="neon-text glitch-hover mt-1 text-3xl font-bold uppercase tracking-[0.2em]">
          Garden
        </h1>
      </div>
      <span className="text-xs uppercase tracking-widest text-muted-foreground">
        {formatDate(today())}
      </span>
    </div>
  );
}
