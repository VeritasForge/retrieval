import { formatDate, today } from "@/lib/utils";

export function DashboardHeader() {
  return (
    <div className="mb-6 flex items-end justify-between pb-3">
      <div>
        <p className="text-[0.65rem] text-muted-foreground">
          ▸ session // garden
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          Garden
        </h1>
      </div>
      <span className="text-xs text-muted-foreground">
        {formatDate(today())}
      </span>
    </div>
  );
}
