"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { ViewTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap } from "@/lib/api";
import { switchSession } from "@/lib/session";
import { browserTimezone } from "@/lib/timezones";

const COPY = {
  login: {
    title: "Sign in",
    submit: "Sign in",
    pending: "Signing in…",
    other: { text: "New here?", link: "Create an account", href: "/register" },
  },
  register: {
    title: "Create your account",
    submit: "Create account",
    pending: "Creating…",
    other: { text: "Already have an account?", link: "Sign in", href: "/login" },
  },
} as const;

export function AuthForm({ mode }: { mode: keyof typeof COPY }) {
  const copy = COPY[mode];
  const isNew = mode === "register";
  const client = useQueryClient();
  const submit = useMutation({
    mutationFn: (form: FormData) => {
      const email = String(form.get("email"));
      const password = String(form.get("password"));
      return unwrap(
        isNew
          ? api.POST("/api/v1/auth/register", {
              body: {
                email,
                password,
                display_name: String(form.get("name")),
                currency: "INR",
                timezone: browserTimezone(),
              },
            })
          : api.POST("/api/v1/auth/login", { body: { email, password } }),
      );
    },
    onSuccess: () => switchSession(client, "/"),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate(new FormData(event.currentTarget));
  };
  const busy = submit.isPending || submit.isSuccess;

  return (
    <ViewTransition enter="page" exit="page" default="none">
      <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
        <p className="mb-10 text-lg font-semibold tracking-tight text-primary">Budget Planner</p>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">{copy.title}</h1>
        <form onSubmit={onSubmit} className="space-y-5">
          {isNew && (
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" autoComplete="name" maxLength={80} required />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={isNew ? "new-password" : "current-password"}
              minLength={isNew ? 10 : undefined}
              maxLength={200}
              aria-describedby={isNew ? "password-hint" : undefined}
              required
            />
            {isNew && (
              <p id="password-hint" className="text-sm text-muted-foreground">
                At least 10 characters.
              </p>
            )}
          </div>
          <AnimatePresence initial={false}>
            {submit.error && (
              <motion.p
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden text-destructive"
              >
                {submit.error.message}
              </motion.p>
            )}
          </AnimatePresence>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? copy.pending : copy.submit}
          </Button>
        </form>
        <p className="mt-6 text-muted-foreground">
          {copy.other.text}{" "}
          <Link
            href={copy.other.href}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {copy.other.link}
          </Link>
        </p>
      </main>
    </ViewTransition>
  );
}
