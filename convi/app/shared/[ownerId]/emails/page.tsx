"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import SharedView from "@/components/sharing/SharedView";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { buttonClass, cardClass } from "@/components/ui/styles";

type Person = {
  id: string;
  name: string;
  description: string | null;
  phone: string | null;
  email_addresses: { id: string; email: string; label: string | null }[];
};

function List({ ownerId }: { ownerId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const q = useCachedQuery<Person[]>(`shared:emails:${ownerId}`, async () => {
    const { data, error } = await supabase
      .from("email_people")
      .select("id, name, description, phone, email_addresses(id, email, label)")
      .eq("user_id", ownerId)
      .order("name");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Person[], error: null };
  });
  if (q.loading) return <ListSkeleton rows={3} />;
  return (
    <>
      <ErrorText>{q.error}</ErrorText>
      {(q.data ?? []).length === 0 && !q.error && <EmptyState icon="✉️" title="No emails." />}
      <ul className="space-y-3">
        {(q.data ?? []).map((p) => (
          <li key={p.id} className={`${cardClass} space-y-2 p-4`}>
            <p className="font-semibold">{p.name}</p>
            {p.description && <p className="whitespace-pre-wrap text-sm">{p.description}</p>}
            <div className="flex flex-wrap gap-2">
              {p.phone && (
                <a href={`tel:${p.phone}`} className={buttonClass("secondary")}>
                  📞 {p.phone}
                </a>
              )}
              {p.email_addresses.map((e) => (
                <a key={e.id} href={`mailto:${e.email}`} className={`${buttonClass("secondary")} break-all`}>
                  ✉️ {e.email}
                  {e.label ? ` · ${e.label}` : ""}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function SharedEmailsPage() {
  const { ownerId } = useParams<{ ownerId: string }>();
  return (
    <SharedView kind="emails" ownerId={ownerId} title="✉️ Emails">
      {() => <List ownerId={ownerId} />}
    </SharedView>
  );
}
