"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { Alert } from "@/components/ui/page";
import { api } from "@/lib/api";
import { auth } from "@/lib/auth-store";
import { SHOW_DEMO_LOGIN } from "@/lib/config";
import { COUNTRY_OPTIONS, currencyOf } from "@/lib/countries";
import { useSignedIn } from "@/lib/session";

interface SignedIn {
  accessToken: string;
  user: { workspaces: { id: string }[] };
}

/** Run a request and show what went wrong right in the form. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };
  return { busy, error, submit };
}

/** The page to go to after signing in: the one that asked for it, if it is ours. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && /^\/(?![/\\])/.test(next) ? next : "/start";
}

/** People who are signed in already have no business on these pages. */
function useLeaveWhenSignedIn() {
  const signedIn = useSignedIn();
  const router = useRouter();
  useEffect(() => {
    if (signedIn) router.replace(nextPath());
  }, [signedIn, router]);
}

const Problem = ({ text }: { text: string | null }) => (text ? <Alert tone="bad">{text}</Alert> : null);
const wide = "w-full";

const DEMO = [
  ["ayesha@example.com", "Owner"],
  ["care@example.com", "Customer care"],
  ["content@example.com", "Content"],
  ["counter@example.com", "Shop counter"],
] as const;
const DEMO_PASSWORD = "password123";

export function LoginForm() {
  useLeaveWhenSignedIn();
  const router = useRouter();
  const { busy, error, submit } = useSubmit();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const login = (as: { email: string; password: string }) =>
    submit(async () => {
      const r = await signInRequest(as);
      const shop = r.user.workspaces[0];
      if (shop) return auth.signIn(r.accessToken, shop.id);
      // Invited people may not belong to a shop until they accept.
      const next = nextPath();
      if (!next.startsWith("/invite")) throw new Error("This login is not part of any shop yet. Open the invite link you were sent, or create a shop.");
      auth.renew(r.accessToken);
      router.replace(next);
    });

  return (
    <>
      <Form onSubmit={() => login({ email: email.trim(), password })}>
        <TextField label="Email" type="email" name="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Password" type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Problem text={error} />
        <Button type="submit" busy={busy} className={wide}>
          Log in
        </Button>
        <p className="flex flex-wrap justify-between gap-2 text-sm">
          <Link href="/forgot">Forgot your password?</Link>
          <Link href="/signup">Create a shop</Link>
        </p>
      </Form>
      {SHOW_DEMO_LOGIN && (
        <section className="grid gap-2 border-t border-rule pt-4">
          <h2 className="text-sm font-medium">Try the demo shop</h2>
          <p className="text-xs text-muted">Each login sees only what its role allows.</p>
          <div className="flex flex-wrap gap-2">
            {DEMO.map(([address, role]) => (
              <Button
                key={address}
                size="sm"
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  setEmail(address);
                  setPassword(DEMO_PASSWORD);
                  void login({ email: address, password: DEMO_PASSWORD });
                }}
              >
                {role}
              </Button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
const signInRequest = (body: { email: string; password: string }) => api.open<SignedIn>("/auth/login", body);

export function SignupForm() {
  useLeaveWhenSignedIn();
  const { busy, error, submit } = useSubmit();
  return (
    <Form
      onSubmit={(v) =>
        submit(async () => {
          const r = await api.open<{ accessToken: string; workspaceId: string }>("/auth/signup", {
            name: v.name,
            email: v.email,
            password: v.password,
            phone: v.phone || undefined,
            workspaceName: v.shop,
            place: v.place || undefined,
            country: v.country,
            currency: currencyOf(v.country),
          });
          auth.signIn(r.accessToken, r.workspaceId);
        })
      }
    >
      <TextField label="Shop name" name="shop" required autoFocus autoComplete="organization" placeholder="Example Gadget" />
      <FieldRow>
        <SelectField label="Country" name="country" options={COUNTRY_OPTIONS} defaultValue="BD" autoComplete="country" help="Sets your currency, couriers and payment gateways" />
        <TextField label="City or area" name="place" placeholder="Mirpur, Dhaka" autoComplete="address-level2" />
      </FieldRow>
      <FieldRow>
        <TextField label="Your name" name="name" required autoComplete="name" />
        <TextField label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="Optional" />
      </FieldRow>
      <TextField label="Email" name="email" type="email" required autoComplete="email" />
      <TextField label="Password" name="password" type="password" required minLength={8} autoComplete="new-password" help="At least 8 characters" />
      <Problem text={error} />
      <Button type="submit" busy={busy} className={wide}>
        Create the shop
      </Button>
      <p className="text-sm text-muted">
        Already have one?{" "}
        <Link href="/login" className="text-ink">
          Log in
        </Link>
      </p>
    </Form>
  );
}

const BackToLogin = () => (
  <p className="text-sm">
    <Link href="/login">Back to log in</Link>
  </p>
);

export function ForgotForm() {
  const { busy, error, submit } = useSubmit();
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo) {
    return (
      <>
        <Alert tone="ok" icon="i-mail" title="Check your email">
          If {sentTo} has a login, a link to set a new password is on its way. It works for a short time.
        </Alert>
        <BackToLogin />
      </>
    );
  }
  return (
    <Form
      onSubmit={(v) =>
        submit(async () => {
          await api.open("/auth/forgot", { email: v.email });
          setSentTo(v.email);
        })
      }
    >
      <TextField label="Email" name="email" type="email" required autoFocus autoComplete="username" />
      <Problem text={error} />
      <Button type="submit" busy={busy} className={wide}>
        Send the link
      </Button>
      <BackToLogin />
    </Form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const { busy, error, submit } = useSubmit();
  const [done, setDone] = useState(false);
  if (!token) {
    return (
      <Message title="This link is not complete" action={<ButtonLink href="/forgot">Ask for a new link</ButtonLink>}>
        Open the link from the email again, or ask for a new one.
      </Message>
    );
  }
  if (done) {
    return (
      <Message title="Your password is changed" action={<ButtonLink href="/login">Log in</ButtonLink>}>
        Every device was signed out. Log in with the new password.
      </Message>
    );
  }
  return (
    <Form
      onSubmit={(v) =>
        submit(async () => {
          if (v.password !== v.again) throw new Error("The two passwords are not the same.");
          await api.open("/auth/reset", { token, password: v.password });
          auth.clear();
          setDone(true);
        })
      }
    >
      <TextField label="New password" name="password" type="password" required minLength={8} autoFocus autoComplete="new-password" help="At least 8 characters" />
      <TextField label="Type it again" name="again" type="password" required minLength={8} autoComplete="new-password" />
      <Problem text={error} />
      <Button type="submit" busy={busy} className={wide}>
        Save the password
      </Button>
      <BackToLogin />
    </Form>
  );
}

export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const { busy, error, submit } = useSubmit();
  if (!token) {
    return <Message title="This invite link is not complete">Ask the person who invited you to send the whole link again.</Message>;
  }
  if (signedIn === undefined) return null;
  // A login without a shop yet has a token but no shop, so look at the token itself.
  const hasLogin = Boolean(auth.token());
  const back = `?next=${encodeURIComponent(`/invite?token=${token}`)}`;
  if (!hasLogin) {
    return (
      <Message
        title="Sign in to join the shop"
        action={
          <>
            <ButtonLink href={`/login${back}`}>Log in</ButtonLink>
            <ButtonLink href={`/signup${back}`} variant="quiet">
              Create a login
            </ButtonLink>
          </>
        }
      >
        Use the email address the invite was sent to.
      </Message>
    );
  }
  return (
    <>
      <p className="text-sm text-muted">You can switch between your shops at any time from the top left corner.</p>
      <Problem text={error} />
      <Button
        busy={busy}
        onClick={() =>
          submit(async () => {
            const r = await api.post<{ workspaceId: string }>("/invites/accept", { token });
            auth.signIn(auth.token() as string, r.workspaceId);
            router.replace("/start");
          })
        }
      >
        Join the shop
      </Button>
    </>
  );
}

function Message({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid gap-3">
      <strong className="font-medium">{title}</strong>
      <p className="text-sm text-muted">{children}</p>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
