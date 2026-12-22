"use client";

/**
 * What a visitor sees if a screen throws while rendering.
 *
 * Without this file Next shows a blank "Application error" page and the only
 * way back is a manual reload, which also loses the tab the person was on.
 * One bad response should cost one screen, not the whole cockpit.
 */

import { useEffect } from "react";

export default function CockpitError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Left in the console for whoever is debugging; nothing is sent anywhere.
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="panel w-full max-w-md p-6 text-center">
        <h1 className="text-base font-semibold text-slate-100">
          That screen hit a problem
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Your data is safe: nothing was changed. Try the screen again, or
          reload the cockpit.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={reset}
            className="flex-1 rounded-lg border border-hud-cyan/40 bg-hud-cyan/10 py-2 text-sm font-medium text-hud-cyan hover:bg-hud-cyan/20"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="flex-1 rounded-lg border border-edge py-2 text-sm text-slate-300 hover:border-hud-cyan/40 hover:text-hud-cyan"
          >
            Reload
          </button>
        </div>
      </div>
    </main>
  );
}
