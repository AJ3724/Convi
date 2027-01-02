import { Icon, type IconName } from "@/components/ui/Icon";
import { tintOf } from "@/lib/colors";

// Row icon in the item's own colour (folders, books)
export function ColorIcon({ name, color }: { name: IconName; color: string }) {
  return (
    <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: tintOf(color), color }}>
      <Icon name={name} size={20} />
    </span>
  );
}
