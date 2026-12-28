"use client";

import { DialogProvider } from "@/components/ui/Dialogs";
import { ToastProvider } from "@/components/ui/Toast";
import ActAsBanner from "@/components/ActAsBanner";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <DialogProvider>
        <ActAsBanner />
        {children}
      </DialogProvider>
    </ToastProvider>
  );
}
