"use client";

import { useState } from "react";
import { logout } from "@/lib/session";
import { Button } from "@/components/ui/Button";

export default function LogoutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className={className}
      loading={busy}
      loadingText="Logging out..."
      onClick={async () => {
        setBusy(true);
        await logout();
      }}
    >
      Log out
    </Button>
  );
}
