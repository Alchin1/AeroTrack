import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .email("Enter a valid email address.");

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use at most 72 characters.")
  .regex(/[A-Za-z]/, "Include at least one letter.")
  .regex(/[0-9]/, "Include at least one number.");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});

export const signUpSchema = z
  .object({
    displayName: z.string().trim().max(80, "Use at most 80 characters.").optional(),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const contactSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Use at most 100 characters."),
  email: emailSchema,
  subject: z.string().trim().min(1, "Enter a subject.").max(150, "Use at most 150 characters."),
  message: z
    .string()
    .trim()
    .min(10, "Write at least 10 characters.")
    .max(5000, "Use at most 5,000 characters."),
});

export const profileSchema = z.object({
  displayName: z.string().trim().max(80, "Use at most 80 characters."),
  homeAirport: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z0-9]{3,4})?$/, "Use a 3-letter IATA or 4-letter ICAO code."),
});

export type FieldErrors = Record<string, string>;

/** Flatten a Zod error into one message per field. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const result: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    result[key] ??= issue.message;
  }
  return result;
}

/** Only allow same-site relative redirects after sign-in. */
export function safeRedirect(target: string | null | undefined, fallback = "/my-flights"): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\"))
    return fallback;
  return target;
}

/** Email link actions the confirmation page completes, with where each one continues. */
const EMAIL_LINK_DESTINATIONS = {
  email: "/my-flights",
  signup: "/my-flights",
  recovery: "/reset-password",
} as const;

export type EmailLinkType = keyof typeof EMAIL_LINK_DESTINATIONS;

export interface EmailLink {
  tokenHash: string;
  type: EmailLinkType;
  destination: string;
}

/**
 * Reads the token hash and action from a Supabase email link
 * (`/auth/confirm?token_hash=…&type=…`). Returns null for anything malformed so the
 * page never sends untrusted input to the auth server.
 */
export function parseEmailLink(params: { get(name: string): string | null }): EmailLink | null {
  const tokenHash = params.get("token_hash") ?? "";
  const type = params.get("type") ?? "";
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(tokenHash)) return null;
  if (!Object.hasOwn(EMAIL_LINK_DESTINATIONS, type)) return null;
  const linkType = type as EmailLinkType;
  return { tokenHash, type: linkType, destination: EMAIL_LINK_DESTINATIONS[linkType] };
}
