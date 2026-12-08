"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { useAuth } from "@/components/providers/auth-provider";
import { Button, Field, Input } from "@/components/ui/primitives";
import { getSupabase } from "@/lib/supabase";
import {
  fieldErrors,
  parseEmailLink,
  resetPasswordSchema,
  safeRedirect,
  signInSchema,
  signUpSchema,
  emailSchema,
  type FieldErrors,
} from "@/lib/validation";

export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-xl border border-border bg-surface p-6 shadow-panel sm:p-8">
        <LogoMark className="mb-5 size-9" />
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export function AccountsUnavailable() {
  return (
    <AuthCard
      title="Accounts are not available"
      description="User accounts have not been configured on this deployment."
    >
      <p className="text-sm text-muted">
        The live map, airports, airlines and analytics work without an account. Recently viewed items are
        still remembered in this browser.
      </p>
      <Link href="/map" className="mt-5 inline-block text-sm font-medium text-accent hover:underline">
        Open the live map →
      </Link>
    </AuthCard>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger"
    >
      {message}
    </p>
  );
}

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/email not confirmed/i.test(message))
    return "Confirm your email address using the link we sent, then sign in.";
  if (/already registered/i.test(message))
    return "An account with this email already exists. Try signing in.";
  if (/rate limit/i.test(message)) return "Too many attempts. Please wait a moment and try again.";
  return message;
}

export function SignInForm() {
  const { configured, user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeRedirect(params.get("next"));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.replace(next);
  }, [user, next, router]);

  if (!configured) return <AccountsUnavailable />;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    setBusy(true);
    const { error } = await getSupabase()!.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (error) setFormError(friendlyAuthError(error.message));
    else router.replace(next);
  }

  return (
    <AuthCard title="Sign in" description="Access your saved aircraft, airports and collections.">
      {params.get("confirmed") && (
        <p className="mb-4 flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[13px] text-success">
          <CheckCircle2 className="size-4" aria-hidden /> Email confirmed. You can sign in now.
        </p>
      )}
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
          />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
          />
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-[13px] text-accent hover:underline">
            Forgot password?
          </Link>
        </div>
        <FormError message={formError} />
        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        New to AeroTrack?{" "}
        <Link
          href={`/register${next !== "/my-flights" ? `?next=${encodeURIComponent(next)}` : ""}`}
          className="font-medium text-accent hover:underline"
        >
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}

export function SignUpForm() {
  const { configured, user } = useAuth();
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (user) router.replace("/my-flights");
  }, [user, router]);

  if (!configured) return <AccountsUnavailable />;
  if (sentTo) {
    return (
      <AuthCard title="Check your email" description={`We sent a confirmation link to ${sentTo}.`}>
        <p className="text-sm text-muted">Open the link to activate your account, then sign in.</p>
        <Link href="/login" className="mt-5 inline-block text-sm font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      </AuthCard>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signUpSchema.safeParse({
      displayName: form.get("displayName") || undefined,
      email: form.get("email"),
      password: form.get("password"),
      confirmPassword: form.get("confirmPassword"),
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setFormError(null);
    setBusy(true);
    const { data, error } = await getSupabase()!.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: { display_name: parsed.data.displayName ?? "" },
        emailRedirectTo: `${window.location.origin}/login?confirmed=1`,
      },
    });
    setBusy(false);
    if (error) return setFormError(friendlyAuthError(error.message));
    if (!data.session) setSentTo(parsed.data.email);
    else router.replace("/my-flights");
  }

  const field = (name: string) => ({
    id: name,
    name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  return (
    <AuthCard
      title="Create your account"
      description="Save aircraft and airports and sync them across devices."
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Display name (optional)" htmlFor="displayName" error={errors.displayName}>
          <Input {...field("displayName")} autoComplete="nickname" maxLength={80} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input {...field("email")} type="email" autoComplete="email" />
        </Field>
        <Field
          label="Password"
          htmlFor="password"
          error={errors.password}
          hint="At least 8 characters with a letter and a number."
        >
          <Input {...field("password")} type="password" autoComplete="new-password" />
        </Field>
        <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword}>
          <Input {...field("confirmPassword")} type="password" autoComplete="new-password" />
        </Field>
        <FormError message={formError} />
        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}

/**
 * Completes a link from an AeroTrack email (`/auth/confirm?token_hash=…&type=…`).
 *
 * Opening the link changes nothing: the one-time token is spent only when the person
 * presses the button. Email security scanners that fetch or pre-render links therefore
 * can no longer use up the token before the recipient does.
 */
export function ConfirmEmailForm() {
  const { configured } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const link = parseEmailLink(params);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!configured) return <AccountsUnavailable />;
  const recovery = link?.type === "recovery";

  if (!link) {
    return (
      <AuthCard
        title="This link is incomplete"
        description="Open the link from your most recent AeroTrack email, or copy the whole address into your browser."
      >
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
          <Link href="/login" className="text-accent hover:underline">
            Sign in
          </Link>
          <Link href="/forgot-password" className="text-accent hover:underline">
            Reset your password
          </Link>
        </div>
      </AuthCard>
    );
  }

  async function onConfirm() {
    if (!link) return;
    setFormError(null);
    setBusy(true);
    const { error } = await getSupabase()!.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (error) {
      setBusy(false);
      setFormError(
        recovery
          ? "This reset link has expired or was already used. Request a new one."
          : "This confirmation link has expired or was already used. If you confirmed already, sign in; otherwise register again to get a new link.",
      );
      return;
    }
    router.replace(link.destination);
  }

  return (
    <AuthCard
      title={recovery ? "Reset your password" : "Confirm your email"}
      description={
        recovery
          ? "Continue to choose a new password for your AeroTrack account."
          : "Press the button to activate your AeroTrack account."
      }
    >
      <div className="space-y-4">
        <FormError message={formError} />
        <Button type="button" className="w-full" size="lg" disabled={busy} onClick={onConfirm}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{" "}
          {recovery ? "Continue" : "Confirm email"}
        </Button>
      </div>
      {formError && (
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
          <Link href="/login" className="text-accent hover:underline">
            Sign in
          </Link>
          <Link href={recovery ? "/forgot-password" : "/register"} className="text-accent hover:underline">
            {recovery ? "Request a new link" : "Register again"}
          </Link>
        </div>
      )}
    </AuthCard>
  );
}

export function ForgotPasswordForm() {
  const { configured } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  if (!configured) return <AccountsUnavailable />;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = emailSchema.safeParse(new FormData(event.currentTarget).get("email"));
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setError(null);
    setBusy(true);
    const { error: authError } = await getSupabase()!.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (authError) setFormError(friendlyAuthError(authError.message));
    else setSent(true);
  }

  return (
    <AuthCard title="Reset your password" description="Enter your account email and we'll send a reset link.">
      {sent ? (
        <p role="status" className="text-sm text-muted">
          If an account exists for that address, a password reset link is on its way. The link expires after a
          short time.
        </p>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label="Email" htmlFor="email" error={error}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "email-error" : undefined}
            />
          </Field>
          <FormError message={formError} />
          <Button type="submit" className="w-full" size="lg" disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Send reset link
          </Button>
        </form>
      )}
      <Link href="/login" className="mt-6 inline-block text-sm text-accent hover:underline">
        Back to sign in
      </Link>
    </AuthCard>
  );
}

export function ResetPasswordForm() {
  const { configured, user, loading } = useAuth();
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!configured) return <AccountsUnavailable />;
  if (loading) {
    return (
      <AuthCard title="Choose a new password">
        <Loader2 className="size-5 animate-spin text-subtle" aria-label="Loading" />
      </AuthCard>
    );
  }
  if (!user) {
    return (
      <AuthCard
        title="Reset link invalid or expired"
        description="Request a new password reset email to continue."
      >
        <Link href="/forgot-password" className="text-sm font-medium text-accent hover:underline">
          Request a new link
        </Link>
      </AuthCard>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = resetPasswordSchema.safeParse({
      password: form.get("password"),
      confirmPassword: form.get("confirmPassword"),
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setBusy(true);
    const { error } = await getSupabase()!.auth.updateUser({ password: parsed.data.password });
    setBusy(false);
    if (error) setFormError(friendlyAuthError(error.message));
    else router.replace("/account?password=updated");
  }

  return (
    <AuthCard title="Choose a new password" description={`For ${user.email}`}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field
          label="New password"
          htmlFor="password"
          error={errors.password}
          hint="At least 8 characters with a letter and a number."
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.password)}
          />
        </Field>
        <Field label="Confirm new password" htmlFor="confirmPassword" error={errors.confirmPassword}>
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.confirmPassword)}
          />
        </Field>
        <FormError message={formError} />
        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Update password
        </Button>
      </form>
    </AuthCard>
  );
}
