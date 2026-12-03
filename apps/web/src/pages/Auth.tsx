import { Trans, useLingui } from "@lingui/react/macro";
import {
  credentialIssue,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  signupRequiresEmailVerification,
  suggestEmailCorrection,
} from "@rakazo/core";
import { Button, Input, InputOTP, InputOTPGroup, InputOTPSlot, Label } from "@rakazo/ui-web";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PasskeySignIn } from "../components/PasskeySignIn";
import { authClient } from "../lib/auth";
import type { AuthCapabilities } from "../lib/auth-capabilities";
import { fetchAuthCapabilities } from "../lib/auth-capabilities";
import { clearSpaceSelection } from "../lib/rpc";
import { runSsoFlow } from "../lib/sso-flow";
import { systemSignIn } from "../lib/system-sign-in";
import { authErrorText, credentialIssueText } from "../lib/user-error";
import { WindowChrome } from "./WindowChrome";

type AuthMode = "in" | "up" | "forgot";

const fieldClass = "mt-2 h-12 rounded-xl px-4 text-base md:text-base";
const CODE_LENGTH = 6;
export const submitClass = "mt-3 h-12 w-full rounded-xl text-base";

/** Evolve checks the person, then returns them to this checkout with a session. */
async function continueWithEvolve(startUrl: string) {
  const start = new URL(startUrl);
  start.searchParams.set("return", window.location.origin);
  const finished = await systemSignIn(start.href, "/api/auth/evolve");
  if (finished === undefined) window.location.assign(start.href);
  else if (finished) window.location.assign(finished);
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const code = searchParams.get("error");
    if (!code) return null;
    return authErrorText({ code }, t`Could not continue`);
  });
  const [pending, setPending] = useState(false);
  const entering = useRef(false);
  const [resetSent, setResetSent] = useState(false);
  // Signup triggers a session refresh that remounts the anonymous auth page.
  const sent = resetSent || searchParams.get("verify") === "email";
  const [reset, setReset] = useState<AuthCapabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState(false);
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [showAdminSignIn, setShowAdminSignIn] = useState(false);
  const signupsClosed = reset?.signupsOpen === false || Boolean(reset?.evolveSsoUrl);
  const effectiveMode: AuthMode = mode === "up" && signupsClosed ? "in" : mode;
  const emailSuggestion = effectiveMode === "up" ? suggestEmailCorrection(email) : null;
  const useCode = Boolean(reset?.passwordAuth && reset.emailCode) && effectiveMode !== "forgot";
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeMode = useCode && !password;
  const codeStep = useCode && codeSent;
  const discreetPasswordSignIn =
    Boolean(reset?.evolveSsoUrl && reset.passwordAuth) && effectiveMode === "in";
  const showPasswordForm =
    Boolean(reset?.passwordAuth) && (!discreetPasswordSignIn || showAdminSignIn);
  const passwordFieldId = effectiveMode === "in" ? "current-password" : "new-password";
  const title =
    sent || codeStep ? (
      <Trans>Check your email</Trans>
    ) : effectiveMode === "in" ? (
      <Trans>Sign in to OCSC Intelligence</Trans>
    ) : effectiveMode === "up" ? (
      <Trans>Create your OCSC Intelligence account</Trans>
    ) : (
      <Trans>Reset your password</Trans>
    );

  useEffect(() => {
    if (mode === "up" && signupsClosed) {
      void navigate("/sign-in", { replace: true });
    }
  }, [mode, navigate, signupsClosed]);

  useEffect(() => {
    setReset(null);
    setCapabilityError(false);
    let active = true;
    void fetchAuthCapabilities()
      .then((capabilities) => {
        if (active) setReset(capabilities);
      })
      .catch(() => {
        if (active) setCapabilityError(true);
      });
    return () => {
      // Do not abort on unmount: a guard redirect that bounces through this
      // page only mounts it for a render or two, and the cancelled fetch then
      // surfaces as a failed request. `active` drops the result; the request
      // keeps its own time bound.
      active = false;
    };
  }, [mode, capabilityAttempt]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!showPasswordForm) return;
    if (codeStep) {
      // An unfinished code would spend one of the code's three attempts.
      if (code.length === CODE_LENGTH) await verifyCode(code);
      return;
    }
    const issue = credentialIssue({
      email,
      password: effectiveMode === "forgot" || codeMode ? undefined : password,
    });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    if (emailSuggestion && warnedEmail !== email) {
      setWarnedEmail(email);
      setEmailBlurred(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (effectiveMode === "forgot") {
        if (!reset?.passwordReset || !reset.resetUrl) {
          setError(t`Password recovery is not configured for this server`);
          return;
        }
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: reset.resetUrl,
        });
        if (result.error) {
          setError(authErrorText(result.error, t`Could not send reset email`));
          return;
        }
        setResetSent(true);
        return;
      }
      const trimmedEmail = email.trim();
      if (codeMode) {
        const request = await authClient.emailOtp.sendVerificationOtp({
          email: trimmedEmail,
          type: "sign-in",
        });
        if (request.error) {
          setError(authErrorText(request.error, t`Could not continue`));
          return;
        }
        setCode("");
        setCodeSent(true);
        return;
      }
      const result =
        effectiveMode === "up"
          ? await authClient.signUp.email({
              email: trimmedEmail,
              password,
              name: name || trimmedEmail.split("@")[0] || "User",
            })
          : await authClient.signIn.email({ email: trimmedEmail, password });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      if (effectiveMode === "up" && signupRequiresEmailVerification(result.data)) {
        setSearchParams({ verify: "email" });
        return;
      }
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  async function verifyCode(otp: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const trimmedEmail = email.trim();
      const result = await authClient.signIn.emailOtp({
        email: trimmedEmail,
        otp,
        // Only used when this creates the account.
        name: effectiveMode === "up" ? name || trimmedEmail.split("@")[0] || "User" : undefined,
      });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        setCode("");
        return;
      }
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function enterApp() {
    clearSpaceSelection();
    // The routes move a signed-in user on once the session refetch lands. Navigating
    // first beats it, so the guards bounce through sign-in and the shell.
    entering.current = true;
    setPending(true);
  }

  function leaveCodeStep() {
    setCodeSent(false);
    setCode("");
    setError(null);
  }

  async function signInWithSso() {
    setError(null);
    try {
      const result = await runSsoFlow(
        (disableRedirect, callbackURL) =>
          authClient.signIn.social({
            disableRedirect,
            provider: "oidc",
            newUserCallbackURL: callbackURL("/onboarding"),
            callbackURL: callbackURL(
              searchParams.get("next") === "/integrations/setup" ? "/integrations/setup" : "/app",
            ),
            errorCallbackURL: callbackURL("/sign-in"),
          }),
        ["/app", "/onboarding", "/integrations/setup", "/sign-in"],
      );
      if (result.error) setError(authErrorText(result.error, t`Could not continue`));
    } catch {
      setError(t`Could not continue`);
    }
  }

  if (!sent && !reset && !capabilityError) {
    return <div className="h-full bg-background" />;
  }

  const adminSignInToggle =
    discreetPasswordSignIn && !sent && !codeStep ? (
      <button
        type="button"
        aria-expanded={showAdminSignIn}
        onClick={() => {
          setShowAdminSignIn((open) => !open);
          setError(null);
        }}
        className="px-2 py-1 text-[11px] text-muted-foreground/60 transition-colors hover:text-muted-foreground"
      >
        <Trans>Admin sign in</Trans>
      </button>
    ) : null;

  return (
    <AuthFrame onSubmit={submit} title={title} footer={adminSignInToggle}>
      {sent ? (
        <div className="w-full text-center">
          <Link to="/sign-in" className="font-medium text-foreground">
            <Trans>Back to sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          {capabilityError ? (
            <div role="alert" className="w-full text-center">
              <p>
                <Trans>Could not load sign-in options</Trans>
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCapabilityAttempt((attempt) => attempt + 1)}
              >
                <Trans>Retry</Trans>
              </Button>
            </div>
          ) : null}
          {reset?.evolveSsoUrl && effectiveMode !== "forgot" && !codeStep ? (
            <Button
              type="button"
              disabled={pending}
              className={submitClass}
              onClick={() =>
                void continueWithEvolve(reset.evolveSsoUrl!).catch(() =>
                  setError(t`Could not continue`),
                )
              }
            >
              <Trans>
                Continue with{" "}
                <img src="/auth/evolve-logo-white.png" alt="Evolve" className="h-3.5 w-auto" />
              </Trans>
            </Button>
          ) : null}
          {reset?.evolveSsoUrl &&
          (!reset.passwordAuth || discreetPasswordSignIn) &&
          effectiveMode !== "forgot" &&
          !showAdminSignIn ? (
            <p className="mt-4 text-center text-sm text-muted-foreground">
              <Trans>
                Use your OCSC Microsoft account through Evolve. Your first sign-in sets up your
                account.
              </Trans>
            </p>
          ) : null}
          {reset?.sso && !reset.passwordAuth && effectiveMode !== "forgot" ? (
            <Button
              type="button"
              disabled={pending}
              className={submitClass}
              onClick={() => void signInWithSso()}
            >
              <Trans>Continue with {reset.sso.name}</Trans>
            </Button>
          ) : null}
          {error && !showPasswordForm ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {showPasswordForm ? (
            <>
              {effectiveMode === "up" && !codeStep ? (
                <div className="mb-4 w-full">
                  <Label htmlFor="name" className="text-muted-foreground">
                    <Trans>Name</Trans>
                  </Label>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t`Your name`}
                    className={fieldClass}
                  />
                </div>
              ) : null}
              {codeStep ? (
                <div className="flex w-full justify-center">
                  <InputOTP
                    aria-label={t({ message: "Code", context: "email sign-in" })}
                    maxLength={CODE_LENGTH}
                    pattern={"^\\d+$"}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    value={code}
                    onChange={setCode}
                    onComplete={(value: string) => void verifyCode(value)}
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((index) => (
                        <InputOTPSlot
                          key={index}
                          index={index}
                          className="size-12 text-lg first:rounded-l-xl last:rounded-r-xl"
                        />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
              ) : (
                <div className={discreetPasswordSignIn ? "mt-6 w-full" : "w-full"}>
                  <Label htmlFor="email" className="text-muted-foreground">
                    <Trans>Email</Trans>
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    autoComplete={
                      effectiveMode === "in" && !discreetPasswordSignIn
                        ? "username webauthn"
                        : "username"
                    }
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailBlurred(false);
                    }}
                    onBlur={() => setEmailBlurred(true)}
                    placeholder={t`Your email address`}
                    type="email"
                    required
                    className={fieldClass}
                  />
                  {emailSuggestion && emailBlurred ? (
                    <p role="status" className="mt-2 text-sm text-warning">
                      <Trans>
                        Did you mean{" "}
                        <button
                          type="button"
                          className="font-medium underline"
                          onClick={() => setEmail(emailSuggestion)}
                        >
                          {emailSuggestion}
                        </button>
                        ?
                      </Trans>
                    </p>
                  ) : null}
                </div>
              )}
              {effectiveMode !== "forgot" && !codeStep ? (
                <div className="mt-4 w-full">
                  <Label htmlFor={passwordFieldId} className="text-muted-foreground">
                    <Trans>Password</Trans>
                  </Label>
                  <Input
                    id={passwordFieldId}
                    name="password"
                    autoComplete={effectiveMode === "in" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t`Password`}
                    type="password"
                    required={!useCode}
                    minLength={effectiveMode === "up" ? MIN_PASSWORD_LENGTH : undefined}
                    maxLength={MAX_PASSWORD_LENGTH}
                    className={fieldClass}
                  />
                  {effectiveMode === "in" && reset?.passwordReset ? (
                    <div className="mt-2 text-right text-sm">
                      <Link to="/forgot-password" className="font-medium text-foreground">
                        <Trans>Forgot password?</Trans>
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="mt-3 w-full text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                disabled={pending || (codeStep && code.length < CODE_LENGTH)}
                className={submitClass}
              >
                {pending ? (
                  <Trans>Working…</Trans>
                ) : codeMode ? (
                  <Trans>Continue</Trans>
                ) : effectiveMode === "in" ? (
                  <Trans>Sign in</Trans>
                ) : effectiveMode === "forgot" ? (
                  <Trans>Send reset link</Trans>
                ) : (
                  <Trans>Create account</Trans>
                )}
              </Button>
              {effectiveMode === "in" && !codeStep && !discreetPasswordSignIn ? (
                <PasskeySignIn
                  disabled={pending}
                  className={submitClass}
                  onSignedIn={enterApp}
                  onError={setError}
                />
              ) : null}
              {codeStep ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={pending}
                  className="mt-3 text-muted-foreground"
                  onClick={leaveCodeStep}
                >
                  <Trans>Back</Trans>
                </Button>
              ) : null}
              {reset?.sso && effectiveMode !== "forgot" && !codeStep ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={pending}
                  className="mt-3 text-muted-foreground"
                  onClick={() => void signInWithSso()}
                >
                  <Trans>Continue with {reset.sso.name}</Trans>
                </Button>
              ) : null}
              {codeStep || (effectiveMode === "in" && signupsClosed) ? null : (
                <p className="mt-8 text-muted-foreground">
                  {effectiveMode === "in" ? (
                    <>
                      <Trans>Don’t have an account?</Trans>{" "}
                      <Link to="/sign-up" className="font-medium text-foreground">
                        <Trans>Sign up</Trans>
                      </Link>
                    </>
                  ) : effectiveMode === "up" ? (
                    <>
                      <Trans>Already have an account?</Trans>{" "}
                      <Link to="/sign-in" className="font-medium text-foreground">
                        <Trans>Sign in</Trans>
                      </Link>
                    </>
                  ) : (
                    <Link to="/sign-in" className="font-medium text-foreground">
                      <Trans>Back to sign in</Trans>
                    </Link>
                  )}
                </p>
              )}
            </>
          ) : null}
        </>
      )}
    </AuthFrame>
  );
}

export function PasswordResetPage() {
  const { t } = useLingui();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") || !params.get("token") ? t`This reset link is invalid or expired` : null,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const token = params.get("token");
    if (!token) return;
    if (password !== confirmation) {
      setError(t`Passwords do not match`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not reset password`));
        return;
      }
      setComplete(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame onSubmit={submit} title={<Trans>Choose a new password</Trans>}>
      {complete ? (
        <div role="status" className="w-full text-center">
          <p className="text-lg">
            <Trans>Password updated</Trans>
          </p>
          <Link to="/sign-in" className="mt-6 inline-block font-medium">
            <Trans>Sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          <PasswordField
            id="new-password"
            label={t`New password`}
            value={password}
            onChange={setPassword}
          />
          <PasswordField
            id="confirm-password"
            label={t`Confirm password`}
            value={confirmation}
            onChange={setConfirmation}
            className="mt-4"
          />
          {error ? (
            <p role="alert" className="mt-3 w-full text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            disabled={pending || !params.get("token")}
            className={submitClass}
          >
            {pending ? <Trans>Working…</Trans> : <Trans>Reset password</Trans>}
          </Button>
          <Link to="/sign-in" className="mt-6 font-medium">
            <Trans>Back to sign in</Trans>
          </Link>
        </>
      )}
    </AuthFrame>
  );
}

export function AuthFrame({
  title,
  onSubmit,
  footer,
  children,
}: {
  title: React.ReactNode;
  onSubmit: (event: React.FormEvent) => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full bg-background text-foreground" data-rakazo-surface="auth">
      <aside className="relative hidden w-[44%] max-w-[640px] shrink-0 overflow-hidden bg-black lg:block">
        <img
          src="/auth/signin-hero.webp"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-bottom"
        />
        <div className="absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-black/60 via-black/30 to-transparent" />
        <div className="relative flex h-full flex-col px-12 pb-12 pt-20 xl:px-16">
          <img src="/auth/ocsc-logo-on-dark.png" alt="OCSC" className="w-48 xl:w-56" />
          <p className="mt-14 max-w-sm text-3xl font-medium leading-tight tracking-tight text-white xl:text-4xl">
            OCSC Intelligence
          </p>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-white/70">
            <Trans>
              Your AI workspace for engineering: tenders, reports, proposals and project knowledge
              in one place.
            </Trans>
          </p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="app-drag flex gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <form onSubmit={onSubmit} className="flex w-full max-w-[420px] flex-col items-center">
            <img
              src="/auth/ocsc-logo-on-light.png"
              alt="OCSC"
              className="w-40 dark:hidden lg:hidden"
            />
            <img
              src="/auth/ocsc-logo-on-dark.png"
              alt="OCSC"
              className="hidden w-40 dark:block dark:lg:hidden"
            />
            <h1
              aria-live="polite"
              className="mb-9 mt-8 text-center text-3xl font-medium tracking-tight lg:mt-0"
            >
              {title}
            </h1>
            {children}
          </form>
        </div>
        <div className="flex flex-col items-center gap-1 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
          <p className="text-xs text-muted-foreground">
            O’Connor Sutton Cronin · Multidisciplinary Consulting Engineers
          </p>
          {footer}
        </div>
      </div>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`w-full ${className}`}>
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        name={id}
        autoComplete="new-password"
        type="password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClass}
      />
    </div>
  );
}
