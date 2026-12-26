"use client";

import { currencyValues, type User } from "@budget/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { InstallHint } from "@/components/install-hint";
import { NativeSelect } from "@/components/native-select";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap } from "@/lib/api";
import { accountsQuery, meQuery } from "@/lib/queries";
import { switchSession } from "@/lib/session";
import { timezoneOptions } from "@/lib/timezones";
import { Assistant } from "./assistant";
import { Backups } from "./backups";

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });

function ProfileForm({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const { data: accounts } = useQuery(accountsQuery);
  // Amounts are already recorded in it, so the server refuses a change too.
  const currencyLocked = !!accounts?.length;
  const [name, setName] = useState(user.display_name);
  const [currency, setCurrency] = useState(user.currency);
  const [timezone, setTimezone] = useState(user.timezone);
  const save = useMutation({
    mutationFn: () =>
      unwrap(api.PATCH("/api/v1/auth/me", { body: { display_name: name, currency, timezone } })),
    onSuccess: (updated) => {
      queryClient.setQueryData(meQuery.queryKey, updated);
      setName(updated.display_name);
      toast.success("Settings saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  const changed =
    name !== user.display_name || currency !== user.currency || timezone !== user.timezone;

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
          maxLength={80}
          required
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="currency">Currency</Label>
          <NativeSelect
            id="currency"
            value={currency}
            disabled={currencyLocked}
            aria-describedby={currencyLocked ? "currency-hint" : undefined}
            onChange={(event) => setCurrency(event.target.value as User["currency"])}
          >
            {currencyValues.map((code) => (
              <option key={code} value={code}>
                {code} · {currencyNames.of(code)}
              </option>
            ))}
          </NativeSelect>
          {currencyLocked && (
            <p id="currency-hint" className="text-sm text-muted-foreground">
              Fixed once you&apos;ve added an account.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="timezone">Timezone</Label>
          <NativeSelect
            id="timezone"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
          >
            {timezoneOptions(user.timezone).map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <Button type="submit" size="lg" disabled={!changed || save.isPending}>
        {save.isPending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}

export function SettingsForm() {
  const client = useQueryClient();
  const unsynced = useQueued().length;
  const { data: user } = useQuery(meQuery);
  const { theme, setTheme } = useTheme();
  const signOut = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout")),
    onSuccess: () => switchSession(client, "/login"),
    onError: (error) => toast.error(error.message),
  });
  if (!user) return null;

  return (
    <div className="space-y-10">
      {/* Start over if the server turns out to have newer values than this device. */}
      <ProfileForm key={`${user.display_name} ${user.currency} ${user.timezone}`} user={user} />
      <div className="max-w-xs space-y-2">
        <Label htmlFor="theme">Appearance</Label>
        <NativeSelect id="theme" value={theme} onChange={(event) => setTheme(event.target.value)}>
          <option value="system">Match my device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </NativeSelect>
      </div>
      <div className="space-y-3">
        <h2 className="font-medium">Bank accounts and cards</h2>
        <Button variant="outline" size="lg" asChild>
          <Link href="/accounts">Add or edit accounts</Link>
        </Button>
      </div>
      <Assistant key={String(user.ai_on)} on={user.ai_on} />
      <Backups timezone={user.timezone} />
      <InstallHint />
      <div className="space-y-3 border-t pt-6">
        <p className="text-muted-foreground">Signed in as {user.email}</p>
        {unsynced > 0 && (
          <p>
            {unsynced} {unsynced === 1 ? "entry hasn't" : "entries haven't"} synced. If you sign out
            now, they stay on this device and sync when you sign in here again.
          </p>
        )}
        <Button
          variant="outline"
          size="lg"
          onClick={() => signOut.mutate()}
          disabled={signOut.isPending}
        >
          {signOut.isPending ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </div>
  );
}
