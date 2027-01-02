// The existing app icon with the name. Swap public/icon-192.png for the teal version when it's ready.
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" width={size} height={size} className="rounded-lg" />
      <span className="text-[19px] font-bold tracking-tight text-ink">Convi</span>
    </span>
  );
}
