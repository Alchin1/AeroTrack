"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useActionState } from "react";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { submitContact, type ContactState } from "./actions";

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(submitContact, { status: "idle" });
  const errors = state.status === "invalid" ? state.errors : {};
  const values = "values" in state ? state.values : undefined;

  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-lg border border-success/30 bg-success/10 p-6">
        <CheckCircle2 className="size-6 text-success" aria-hidden />
        <p className="mt-3 font-medium text-fg">Message received</p>
        <p className="mt-1 text-sm text-muted">
          Thanks for getting in touch. Replies are sent to the email you provided.
        </p>
      </div>
    );
  }

  const describe = (name: keyof NonNullable<typeof values>) => ({
    id: name,
    name,
    defaultValue: values?.[name] ?? "",
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  return (
    <form action={action} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name" error={errors.name}>
          <Input {...describe("name")} autoComplete="name" maxLength={100} required />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input {...describe("email")} type="email" autoComplete="email" required />
        </Field>
      </div>
      <Field label="Subject" htmlFor="subject" error={errors.subject}>
        <Input {...describe("subject")} maxLength={150} required />
      </Field>
      <Field label="Message" htmlFor="message" error={errors.message}>
        <Textarea {...describe("message")} rows={6} maxLength={5000} required />
      </Field>
      {/* Honeypot: hidden from people and assistive technology. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {state.status === "unconfigured" && (
        <p
          role="alert"
          className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[13px] text-warning"
        >
          Your message was not sent: message delivery is not configured on this deployment. Please open an
          issue on GitHub instead.
        </p>
      )}
      {state.status === "error" && (
        <p
          role="alert"
          className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger"
        >
          {state.message}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Send message
      </Button>
    </form>
  );
}
