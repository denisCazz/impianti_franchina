export default function Loading() {
  return (
    <div className="flex items-center gap-3 py-16 text-sm text-[#5c564c]" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#1d6b3a] border-t-transparent" />
      Caricamento…
    </div>
  );
}
