import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmEmailForm } from "@/components/auth/auth-forms";

const verifyOtp = vi.fn();
const replace = vi.fn();
let query = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ configured: true, user: null, loading: false }),
}));
vi.mock("@/lib/supabase", () => ({
  getSupabase: () => ({ auth: { verifyOtp } }),
}));

const HASH = "a3f9c1e07b5d4e2f8a6c9b1d3e5f7a9c2b4d6e8f0a1c3e5f7b9d1e3f";

describe("ConfirmEmailForm", () => {
  beforeEach(() => {
    verifyOtp.mockReset();
    replace.mockReset();
  });

  it("does not spend the token until the button is pressed", async () => {
    query = `token_hash=${HASH}&type=email`;
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    render(<ConfirmEmailForm />);
    expect(screen.getByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
    expect(verifyOtp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /confirm email/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/my-flights"));
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: HASH, type: "email" });
  });

  it("explains an expired or used link", async () => {
    query = `token_hash=${HASH}&type=email`;
    verifyOtp.mockResolvedValue({ data: {}, error: { message: "Email link is invalid or has expired" } });
    render(<ConfirmEmailForm />);
    fireEvent.click(screen.getByRole("button", { name: /confirm email/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/expired or was already used/);
    expect(replace).not.toHaveBeenCalled();
  });

  it("continues recovery links to the new-password form", async () => {
    query = `token_hash=${HASH}&type=recovery`;
    verifyOtp.mockResolvedValue({ data: {}, error: null });
    render(<ConfirmEmailForm />);
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/reset-password"));
  });

  it("rejects malformed links without contacting the auth server", () => {
    query = "token_hash=x&type=email";
    render(<ConfirmEmailForm />);
    expect(screen.getByRole("heading", { name: "This link is incomplete" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
