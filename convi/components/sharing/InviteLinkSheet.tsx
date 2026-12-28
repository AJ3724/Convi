"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button, ButtonLink } from "@/components/ui/Button";
import { copyText } from "@/lib/places";

// The invitation link, shown once right after it is created (only its hash is stored).
export default function InviteLinkSheet({
  path,
  what,
  onClose,
}: {
  path: string | null; // "/invite/<token>"
  what: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const url = path ? `${window.location.origin}${path}` : "";
  const text = `You're invited to ${what} on Convi: ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <Sheet
      open={!!path}
      onClose={onClose}
      dismissable={false}
      title="Invitation link"
      description="This link is shown only now. Send it privately; if it gets lost, create a new one."
      footer={
        <Button variant="primary" className="flex-1" onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className="select-all break-all rounded-xl bg-gray-100 p-3 font-mono text-sm dark:bg-zinc-800">{url}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button
          onClick={async () => {
            setCopied(await copyText(url));
          }}
        >
          {copied ? "Copied ✓" : "📋 Copy link"}
        </Button>
        <ButtonLink href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          💬 WhatsApp
        </ButtonLink>
        {canShare && (
          <Button onClick={() => navigator.share({ title: "Convi invitation", text, url }).catch(() => undefined)}>
            📤 Share…
          </Button>
        )}
      </div>
      <p className="text-sm text-muted">
        Opening the link never shares anything by itself: the person sees what you share and must tap Accept. They
        need a Convi account, which only the administrator can create.
      </p>
    </Sheet>
  );
}
