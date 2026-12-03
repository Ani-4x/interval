"use client";

import { useState, type FormEvent } from "react";
import { Close, Trigger } from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";

const sessionKey = ["account-session"] as const;
const inputClass = "mt-1 block h-10 w-full rounded-[var(--radius-sm)] border border-line-strong bg-bg px-3 text-sm";

export function AccountMenu() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => api.session(signal) });
  const user = session.data?.user;
  const account = useMutation({
    gcTime: 0,
    mutationFn: (request: {
      action: "login" | "signup" | "logout";
      credentials?: { email: string; password: string };
    }) => api.changeSession(request.action, request.credentials),
    onSuccess: async (response) => {
      await queryClient.cancelQueries({ queryKey: sessionKey });
      queryClient.setQueryData(sessionKey, response);
      setOpen(false);
      account.reset();
    },
  });

  const signup = mode === "signup";
  const label = signup ? "Create account" : "Sign in";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    account.mutate({
      action: mode,
      credentials: {
        email: String(fields.get("email") ?? ""),
        password: String(fields.get("password") ?? ""),
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (account.isPending) return;
      if (nextOpen) setMode("login");
      account.reset();
      setOpen(nextOpen);
    }}>
      <Trigger asChild>
        <Button variant="ghost" size="sm" aria-label={user ? "Account" : "Sign in or create an account"}>
          <UserRound aria-hidden />
          <span className="hidden sm:inline">{user ? "Account" : "Sign in"}</span>
        </Button>
      </Trigger>
      <DialogContent className="max-w-sm p-6">
        <Close asChild>
          <Button className="absolute right-3 top-3" variant="ghost" size="icon" aria-label="Close" disabled={account.isPending}>
            <X aria-hidden />
          </Button>
        </Close>
        <DialogTitle className="pr-8 text-xl font-semibold">{user ? "Your account" : label}</DialogTitle>
        <DialogDescription className="mt-2 break-words text-sm text-muted">
          {user ? user.email : signup ? "Use your email to create an Interval account." : "Sign in to your Interval account."}
        </DialogDescription>

        {session.isPending ? (
          <p role="status" className="mt-5 text-sm text-muted">Checking your session…</p>
        ) : session.isError && !session.data ? (
          <div className="mt-5 space-y-3">
            <p role="alert" className="text-sm">Couldn’t check your session.</p>
            <Button variant="outline" onClick={() => session.refetch()}>Retry</Button>
          </div>
        ) : user ? (
          <Button className="mt-5" variant="outline" disabled={account.isPending} onClick={() => account.mutate({ action: "logout" })}>
            {account.isPending ? "Signing out…" : "Sign out"}
          </Button>
        ) : (
          <>
            <form className="mt-5 space-y-4" onSubmit={submit}>
              <label className="block text-sm">
                Email
                <input className={inputClass} type="email" name="email" autoComplete="username" required maxLength={254} />
              </label>
              <label className="block text-sm">
                Password
                <input
                  key={mode}
                  className={inputClass}
                  type="password"
                  name="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  required
                  minLength={signup ? 12 : undefined}
                  maxLength={128}
                  aria-describedby={signup ? "account-password-hint" : undefined}
                />
                {signup && <span id="account-password-hint" className="mt-1 block text-muted">Use at least 12 characters.</span>}
              </label>
              <Button type="submit" className="w-full" disabled={account.isPending}>
                {account.isPending ? (signup ? "Creating account…" : "Signing in…") : label}
              </Button>
            </form>
            <Button className="mt-4" variant="link" disabled={account.isPending} onClick={() => {
              account.reset();
              setMode(signup ? "login" : "signup");
            }}>
              {signup ? "Already have an account? Sign in" : "New to Interval? Create an account"}
            </Button>
          </>
        )}
        {account.error && <p role="alert" className="mt-4 text-sm text-fg">{account.error.message}</p>}
      </DialogContent>
    </Dialog>
  );
}
