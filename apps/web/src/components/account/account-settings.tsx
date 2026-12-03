"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { Button, buttonClasses, Field, Input, Panel, Select } from "@/components/ui/primitives";
import { setPreferences, usePreferences, type MapStyleId, type ThemePreference } from "@/lib/preferences";
import { getSupabase } from "@/lib/supabase";
import { AVIATION_UNITS, METRIC_UNITS, type UnitPreferences } from "@/lib/units";
import { getProfile, updateProfile } from "@/lib/user-data";
import { fieldErrors, profileSchema, resetPasswordSchema, type FieldErrors } from "@/lib/validation";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Panel>
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      <div className="px-5 py-5">{children}</div>
    </Panel>
  );
}

function Saved({ show, text = "Saved" }: { show: boolean; text?: string }) {
  if (!show) return null;
  return (
    <span role="status" className="inline-flex items-center gap-1 text-[13px] text-success">
      <CheckCircle2 className="size-4" aria-hidden /> {text}
    </span>
  );
}

function PreferencesSection({ signedIn }: { signedIn: boolean }) {
  const prefs = usePreferences();
  const unit = <K extends keyof UnitPreferences>(key: K, value: UnitPreferences[K]) =>
    setPreferences({ units: { ...prefs.units, [key]: value } });
  return (
    <Section
      title="Display preferences"
      description={
        signedIn
          ? "Saved to your account and applied on every device you sign in to."
          : "Saved in this browser. Sign in to sync them across devices."
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Theme" htmlFor="pref-theme">
          <Select
            id="pref-theme"
            value={prefs.theme}
            onChange={(e) => setPreferences({ theme: e.target.value as ThemePreference })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">Match system</option>
          </Select>
        </Field>
        <Field label="Default map style" htmlFor="pref-map">
          <Select
            id="pref-map"
            value={prefs.mapStyle}
            onChange={(e) => setPreferences({ mapStyle: e.target.value as MapStyleId })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="streets">Streets</option>
            <option value="satellite">Satellite</option>
          </Select>
        </Field>
        <Field label="Altitude" htmlFor="pref-alt">
          <Select
            id="pref-alt"
            value={prefs.units.altitude}
            onChange={(e) => unit("altitude", e.target.value as UnitPreferences["altitude"])}
          >
            <option value="ft">Feet (ft)</option>
            <option value="m">Metres (m)</option>
          </Select>
        </Field>
        <Field label="Speed" htmlFor="pref-speed">
          <Select
            id="pref-speed"
            value={prefs.units.speed}
            onChange={(e) => unit("speed", e.target.value as UnitPreferences["speed"])}
          >
            <option value="kt">Knots (kt)</option>
            <option value="kmh">Kilometres per hour</option>
            <option value="mph">Miles per hour</option>
          </Select>
        </Field>
        <Field label="Distance" htmlFor="pref-dist">
          <Select
            id="pref-dist"
            value={prefs.units.distance}
            onChange={(e) => unit("distance", e.target.value as UnitPreferences["distance"])}
          >
            <option value="nm">Nautical miles</option>
            <option value="km">Kilometres</option>
            <option value="mi">Statute miles</option>
          </Select>
        </Field>
        <Field label="Vertical speed" htmlFor="pref-vs">
          <Select
            id="pref-vs"
            value={prefs.units.vertical}
            onChange={(e) => unit("vertical", e.target.value as UnitPreferences["vertical"])}
          >
            <option value="fpm">Feet per minute</option>
            <option value="ms">Metres per second</option>
          </Select>
        </Field>
        <Field label="Temperature" htmlFor="pref-temp">
          <Select
            id="pref-temp"
            value={prefs.units.temperature}
            onChange={(e) => unit("temperature", e.target.value as UnitPreferences["temperature"])}
          >
            <option value="c">Celsius</option>
            <option value="f">Fahrenheit</option>
          </Select>
        </Field>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => setPreferences({ units: AVIATION_UNITS })}>
          Use aviation units
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setPreferences({ units: METRIC_UNITS })}>
          Use metric units
        </Button>
      </div>
    </Section>
  );
}

function ProfileSection({ userId }: { userId: string }) {
  const [displayName, setDisplayName] = useState("");
  const [homeAirport, setHomeAirport] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  // Inputs stay disabled until the stored profile has loaded, so a late response
  // can never overwrite what the user typed.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    getProfile(userId)
      .then((profile) => {
        setDisplayName(profile?.display_name ?? "");
        setHomeAirport(profile?.home_airport ?? "");
      })
      .catch((e: Error) => setMessage(e.message))
      .finally(() => setLoaded(true));
  }, [userId]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = profileSchema.safeParse({ displayName, homeAirport });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setStatus("saving");
    try {
      await updateProfile(userId, {
        display_name: parsed.data.displayName || null,
        home_airport: parsed.data.homeAirport || null,
      });
      await getSupabase()?.auth.updateUser({ data: { display_name: parsed.data.displayName } });
      setStatus("saved");
    } catch (e) {
      setStatus("error");
      setMessage(e instanceof Error ? e.message : "Could not save your profile.");
    }
  }

  return (
    <Section title="Profile">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name" htmlFor="displayName" error={errors.displayName}>
            <Input
              id="displayName"
              disabled={!loaded}
              value={displayName}
              maxLength={80}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field
            label="Home airport"
            htmlFor="homeAirport"
            error={errors.homeAirport}
            hint="IATA or ICAO code, e.g. LHR"
          >
            <Input
              id="homeAirport"
              disabled={!loaded}
              value={homeAirport}
              maxLength={4}
              onChange={(e) => setHomeAirport(e.target.value.toUpperCase())}
            />
          </Field>
        </div>
        {message && status === "error" && (
          <p role="alert" className="text-[13px] text-danger">
            {message}
          </p>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={status === "saving" || !loaded}>
            {status === "saving" && <Loader2 className="size-3.5 animate-spin" aria-hidden />} Save profile
          </Button>
          <Saved show={status === "saved"} />
          {homeAirport && /^[A-Z0-9]{3,4}$/.test(homeAirport) && (
            <Link
              href={`/airports/${homeAirport}`}
              className="ml-auto text-[13px] text-accent hover:underline"
            >
              View {homeAirport}
            </Link>
          )}
        </div>
      </form>
    </Section>
  );
}

function PasswordSection() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parsed = resetPasswordSchema.safeParse({
      password: form.get("password"),
      confirmPassword: form.get("confirmPassword"),
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setStatus("saving");
    const { error: authError } = await getSupabase()!.auth.updateUser({ password: parsed.data.password });
    if (authError) {
      setError(authError.message);
      setStatus("idle");
    } else {
      setError(null);
      setStatus("saved");
      formElement.reset();
    }
  }
  return (
    <Section title="Password">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password" htmlFor="password" error={errors.password}>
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
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" variant="secondary" disabled={status === "saving"}>
            Change password
          </Button>
          <Saved show={status === "saved"} text="Password updated" />
        </div>
      </form>
    </Section>
  );
}

export function AccountSettings() {
  const { configured, user, loading, signOut } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  return (
    <div className="space-y-6">
      {params.get("password") === "updated" && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[13px] text-success"
        >
          <CheckCircle2 className="size-4" aria-hidden /> Your password has been updated.
        </p>
      )}
      {configured && !loading && !user && (
        <Panel className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[13px] text-muted">
            Sign in to manage your profile and sync preferences across devices.
          </p>
          <Link href="/login?next=/account" className={buttonClasses("primary", "sm")}>
            Sign in
          </Link>
        </Panel>
      )}
      {user && (
        <Panel className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-xs text-subtle">Signed in as</p>
            <p className="text-sm font-medium text-fg">{user.email}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await signOut();
              router.push("/");
            }}
          >
            Sign out
          </Button>
        </Panel>
      )}
      {user && <ProfileSection userId={user.id} />}
      <PreferencesSection signedIn={Boolean(user)} />
      {user && <PasswordSection />}
    </div>
  );
}
