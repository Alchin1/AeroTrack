import { describe, expect, it } from "vitest";
import {
  contactSchema,
  fieldErrors,
  parseEmailLink,
  profileSchema,
  safeRedirect,
  signUpSchema,
} from "./validation";

describe("signUpSchema", () => {
  const valid = {
    email: "pilot@example.com",
    password: "cleared4takeoff",
    confirmPassword: "cleared4takeoff",
  };

  it("accepts a valid registration", () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects weak or mismatched passwords with field-level messages", () => {
    const weak = signUpSchema.safeParse({ ...valid, password: "short", confirmPassword: "short" });
    expect(weak.success).toBe(false);
    if (!weak.success) expect(fieldErrors(weak.error).password).toMatch(/8 characters/);

    const mismatch = signUpSchema.safeParse({ ...valid, confirmPassword: "different1" });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success)
      expect(fieldErrors(mismatch.error).confirmPassword).toBe("Passwords do not match.");
  });

  it("rejects invalid email addresses", () => {
    const result = signUpSchema.safeParse({ ...valid, email: "not-an-email" });
    expect(result.success).toBe(false);
  });
});

describe("contactSchema", () => {
  it("trims input and enforces a minimum message length", () => {
    const ok = contactSchema.safeParse({
      name: " Ada ",
      email: "a@b.co",
      subject: "Hi",
      message: "A useful message",
    });
    expect(ok.success && ok.data.name).toBe("Ada");
    const short = contactSchema.safeParse({ name: "Ada", email: "a@b.co", subject: "Hi", message: "short" });
    expect(short.success).toBe(false);
  });
});

describe("profileSchema", () => {
  it("normalises and validates the home airport code", () => {
    expect(profileSchema.parse({ displayName: "", homeAirport: "lhr" }).homeAirport).toBe("LHR");
    expect(profileSchema.parse({ displayName: "", homeAirport: "" }).homeAirport).toBe("");
    expect(profileSchema.safeParse({ displayName: "", homeAirport: "LONDON" }).success).toBe(false);
  });
});

describe("safeRedirect", () => {
  it.each([
    ["/map", "/map"],
    ["/airports/LHR?x=1", "/airports/LHR?x=1"],
    ["https://evil.example", "/my-flights"],
    ["//evil.example", "/my-flights"],
    ["/\\evil.example", "/my-flights"],
    [null, "/my-flights"],
  ])("%s -> %s", (input, expected) => {
    expect(safeRedirect(input)).toBe(expected);
  });
});

describe("parseEmailLink", () => {
  const link = (query: string) => parseEmailLink(new URLSearchParams(query));
  const hash = "a3f9c1e07b5d4e2f8a6c9b1d3e5f7a9c2b4d6e8f0a1c3e5f7b9d1e3f";

  it("accepts signup confirmation and recovery links", () => {
    expect(link(`token_hash=${hash}&type=email`)).toEqual({
      tokenHash: hash,
      type: "email",
      destination: "/my-flights",
    });
    expect(link(`token_hash=pkce_${hash}&type=signup`)?.destination).toBe("/my-flights");
    expect(link(`token_hash=${hash}&type=recovery`)?.destination).toBe("/reset-password");
  });

  it.each([
    "",
    `type=email`,
    `token_hash=${hash}`,
    `token_hash=${hash}&type=invite`,
    `token_hash=${hash}&type=toString`,
    `token_hash=short&type=email`,
    `token_hash=${hash}%3Cscript%3E&type=email`,
  ])("rejects malformed link %j", (query) => {
    expect(link(query)).toBeNull();
  });
});
