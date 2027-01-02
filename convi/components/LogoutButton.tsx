"use client";

import { useState } from "react";
import { logout } from "@/lib/session";
import { Button } from "@/components/ui/Button";
import type { ButtonVariant } from "@/components/ui/styles";

export default function LogoutButton({ className, variant = "secondary" }: { className?: string; variant?: ButtonVariant }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className={className}
      variant={variant}
      icon="logout"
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
