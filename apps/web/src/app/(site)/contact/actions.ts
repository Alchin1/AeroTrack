"use server";

import { createClient } from "@supabase/supabase-js";
import { contactSchema, fieldErrors, type FieldErrors } from "@/lib/validation";

export type ContactValues = { name: string; email: string; subject: string; message: string };

export type ContactState =
  | { status: "idle" }
  | { status: "invalid"; errors: FieldErrors; values: ContactValues }
  | { status: "sent" }
  | { status: "unconfigured"; values: ContactValues }
  | { status: "error"; message: string; values: ContactValues };

/**
 * Stores a contact message in Supabase (insert-only table, unreadable via the
 * public API). When storage is not configured the user is told the message was
 * not delivered — it is never reported as sent.
 */
export async function submitContact(_previous: ContactState, formData: FormData): Promise<ContactState> {
  // Honeypot field: real users never fill it in.
  if (formData.get("website")) return { status: "sent" };

  // Echo values back so the form keeps them (React resets forms after an action).
  const values: ContactValues = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    subject: String(formData.get("subject") ?? ""),
    message: String(formData.get("message") ?? ""),
  };
  const parsed = contactSchema.safeParse(values);
  if (!parsed.success) return { status: "invalid", errors: fieldErrors(parsed.error), values };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { status: "unconfigured", values };

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await supabase.from("contact_messages").insert(parsed.data);
  if (error)
    return {
      status: "error",
      message: "Your message could not be delivered. Please try again later.",
      values,
    };
  return { status: "sent" };
}
