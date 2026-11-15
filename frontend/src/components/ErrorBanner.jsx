// Inline error banner (used at top of pages).
export default function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="mb-4 flex items-center justify-between rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-300">
      <span>{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="text-red-300 underline hover:text-red-200 t-fast">retry</button>
      )}
    </div>
  );
}
