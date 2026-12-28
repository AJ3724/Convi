"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import SharedView from "@/components/sharing/SharedView";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { buttonClass, cardClass } from "@/components/ui/styles";

type Contact = {
  id: string;
  name: string;
  notes: string | null;
  contact_phones: { id: string; number_e164: string }[];
  contact_emails: { id: string; email: string }[];
};

function List({ ownerId }: { ownerId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const q = useCachedQuery<Contact[]>(`shared:contacts:${ownerId}`, async () => {
    const { data, error } = await supabase
      .from("contacts")
      .select("id, name, notes, contact_phones(id, number_e164), contact_emails(id, email)")
      .eq("user_id", ownerId)
      .order("name");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Contact[], error: null };
  });
  if (q.loading) return <ListSkeleton rows={3} />;
  return (
    <>
      <ErrorText>{q.error}</ErrorText>
      {(q.data ?? []).length === 0 && !q.error && <EmptyState icon="👥" title="No contacts." />}
      <ul className="space-y-3">
        {(q.data ?? []).map((c) => (
          <li key={c.id} className={`${cardClass} space-y-2 p-4`}>
            <p className="font-semibold">{c.name}</p>
            {c.notes && <p className="whitespace-pre-wrap text-sm">{c.notes}</p>}
            <div className="flex flex-wrap gap-2">
              {c.contact_phones.map((p) => (
                <a key={p.id} href={`tel:${p.number_e164}`} className={buttonClass("secondary")}>
                  📞 {p.number_e164}
                </a>
              ))}
              {c.contact_emails.map((e) => (
                <a key={e.id} href={`mailto:${e.email}`} className={`${buttonClass("secondary")} break-all`}>
                  ✉️ {e.email}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function SharedContactsPage() {
  const { ownerId } = useParams<{ ownerId: string }>();
  return (
    <SharedView kind="contacts" ownerId={ownerId} title="👥 Contacts">
      {() => <List ownerId={ownerId} />}
    </SharedView>
  );
}
