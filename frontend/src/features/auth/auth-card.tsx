import type { ReactNode } from "react";

export function AuthCard({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <div className="grid w-full max-w-md gap-5 rounded-panel bg-cotton p-6 shadow-lift sm:p-8">
      <div className="grid gap-1">
        <h1 className="text-2xl">{title}</h1>
        {intro && <p className="text-sm text-muted">{intro}</p>}
      </div>
      {children}
    </div>
  );
}
