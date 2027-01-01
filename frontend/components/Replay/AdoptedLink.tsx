import Link from "next/link";

export function AdoptedLink({ id, count }: { id: string; count?: number }) {
  if (!count) return null;
  return (
    <Link href={`/replay/${id}#review`}
      className="inline-flex items-center whitespace-nowrap rounded-full bg-cyan/15 px-2.5 py-1 text-xs font-bold text-cyan hover:underline">
      採納建議 {count} 次
    </Link>
  );
}
