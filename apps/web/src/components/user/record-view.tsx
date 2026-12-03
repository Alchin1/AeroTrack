"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { recordRecentView, type ItemType } from "@/lib/user-data";

/** Records a page view in the user's recently viewed list (local, and in the account when signed in). */
export function RecordView({
  type,
  itemRef,
  label,
}: {
  type: ItemType;
  itemRef: string;
  label: string | null;
}) {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    recordRecentView({ item_type: type, item_ref: itemRef, label }, Boolean(user)).catch(() => undefined);
  }, [type, itemRef, label, user, loading]);
  return null;
}
