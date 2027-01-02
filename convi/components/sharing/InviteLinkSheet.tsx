"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button, ButtonLink } from "@/components/ui/Button";
import { copyText } from "@/lib/places";

// The invitation link, shown once right after it is created (only its hash is stored).
export default function InviteLinkSheet({
  url,
  what,
  onClose,
}: {
  url: string | null; // full https://<production site>/invite/<token>
  what: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `You're invited to ${what} on Convi: ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <Sheet
      open={!!url}
      onClose={onClose}
      dismissable={false}
      title="Invitation link"
      description="Shown only now. Send it privately."
      footer={
        <Button variant="primary" className="flex-1" onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className="select-all break-all rounded-xl border border-line bg-ground px-3.5 py-3 font-mono text-[13px] text-ink">{url ?? ""}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button
          icon={copied ? "check" : "copy"}
          onClick={async () => {
            if (url) setCopied(await copyText(url));
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </Button>
        <ButtonLink icon="message" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </ButtonLink>
        {canShare && (
          <Button icon="send" onClick={() => navigator.share({ title: "Convi invitation", text, url: url ?? undefined }).catch(() => undefined)}>
            Share
          </Button>
        )}
      </div>
      <p className="text-[13px] text-muted">They see what you share and must tap Accept. They need a Convi account.</p>
    </Sheet>
  );
}
