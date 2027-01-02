"use client";

import { DialogProvider } from "@/components/ui/Dialogs";
import { ToastProvider } from "@/components/ui/Toast";
import AppShell from "@/components/shell/AppShell";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <DialogProvider>
        <AppShell>{children}</AppShell>
      </DialogProvider>
    </ToastProvider>
  );
}
