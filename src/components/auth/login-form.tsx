'use client';

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Input,
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  Label,
  toast,
} from '@amdlre/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowLeft, ArrowRight, MailCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { requestOtpAction, verifyOtpAction } from '@/actions/auth';
import type { ActionResult } from '@/lib/action-result';
import { OTP_LENGTH } from '@/lib/auth/constants';
import {
  codeStepSchema,
  emailStepSchema,
  type CodeStepInput,
  type EmailStepInput,
} from '@/lib/validations/auth';

type Props = { next?: string };

type Failure = Extract<ActionResult, { ok: false }>;

/** Seconds before "send a new code" is offered again (the server still enforces its limit). */
const RESEND_COOLDOWN_SECONDS = 60;

/** Two steps: email → 6-digit code. Only addresses in ADMIN_EMAILS ever receive a code. */
export function LoginForm({ next }: Props) {
  const [email, setEmail] = useState<string | null>(null);

  return email ? (
    <CodeStep
      email={email}
      next={next}
      onChangeEmail={() => {
        setEmail(null);
      }}
    />
  ) : (
    <EmailStep onSent={setEmail} />
  );
}

function useFailureMessage() {
  const t = useTranslations('auth.login');
  const tErrors = useTranslations('errors');
  return (failure: Failure) =>
    failure.error === 'rateLimited' && failure.retryAfterSeconds
      ? t('rateLimitedRetry', { minutes: Math.ceil(failure.retryAfterSeconds / 60) })
      : tErrors(failure.error);
}

function FormError({ message }: { message: string | null }) {
  const t = useTranslations('auth.login');
  if (!message) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertCircle className="size-4" aria-hidden />
      <AlertTitle>{t('failedTitle')}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const t = useTranslations('auth.login');
  const tValidation = useTranslations('validation');
  const locale = useLocale();
  const failureMessage = useFailureMessage();
  const [isPending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<EmailStepInput>({
    resolver: zodResolver(emailStepSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await requestOtpAction({ email: values.email, locale });
      if (result.ok) {
        onSent(values.email);
        return;
      }
      if (result.fieldErrors?.email) setError('email', { message: result.fieldErrors.email });
      setFormError(failureMessage(result));
    });
  });

  const emailError = errors.email?.message
    ? tValidation(errors.email.message as 'required')
    : undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={formError} />

      <div className="space-y-2">
        <Label htmlFor="email">{t('email')}</Label>
        <Input
          id="email"
          type="email"
          dir="ltr"
          autoComplete="username"
          autoFocus
          placeholder={t('emailPlaceholder')}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
          {...register('email')}
        />
        {emailError && (
          <p id="email-error" className="text-xs text-destructive">
            {emailError}
          </p>
        )}
      </div>

      <Button type="submit" className="w-full" isLoading={isPending} disabled={isPending}>
        {isPending ? t('sendingCode') : t('sendCode')}
      </Button>
    </form>
  );
}

function CodeStep({
  email,
  next,
  onChangeEmail,
}: {
  email: string;
  next?: string;
  onChangeEmail: () => void;
}) {
  const t = useTranslations('auth.login');
  const tValidation = useTranslations('validation');
  const locale = useLocale();
  const failureMessage = useFailureMessage();
  const [isPending, startTransition] = useTransition();
  const [isResending, startResend] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((s) => s - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [cooldown]);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<CodeStepInput>({
    resolver: zodResolver(codeStepSchema),
    defaultValues: { code: '' },
  });

  // The input is disabled while verifying; once a failure comes back, put the cursor back in it.
  useEffect(() => {
    if (!isPending && formError) setFocus('code');
  }, [isPending, formError, setFocus]);

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      // On success the action redirects, so a result only comes back on failure.
      const result = await verifyOtpAction({ email, code: values.code, locale, next });
      if (result.ok) return;
      if (result.fieldErrors?.code) setError('code', { message: result.fieldErrors.code });
      reset({ code: '' });
      setFormError(failureMessage(result));
    });
  });

  const resend = () => {
    setFormError(null);
    startResend(async () => {
      const result = await requestOtpAction({ email, locale });
      if (!result.ok) {
        setFormError(failureMessage(result));
        return;
      }
      reset({ code: '' });
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast({ title: t('codeResent') });
    });
  };

  const codeError = errors.code?.message
    ? tValidation(errors.code.message as 'required')
    : undefined;
  const BackIcon = locale === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
        <MailCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p>
          {t('codeSentTo')}{' '}
          <span dir="ltr" className="font-medium break-all">
            {email}
          </span>
        </p>
      </div>

      <FormError message={formError} />

      <div className="space-y-2">
        <Label htmlFor="code">{t('code')}</Label>
        {/* Digits always run left to right, in both languages. */}
        <div dir="ltr" className="flex justify-center">
          <Controller
            control={control}
            name="code"
            render={({ field }) => (
              <InputOTP
                ref={field.ref}
                id="code"
                maxLength={OTP_LENGTH}
                pattern="^\d+$"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                onComplete={() => void onSubmit()}
                disabled={isPending}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? 'code-error' : 'code-hint'}
              >
                <InputOTPGroup>
                  {Array.from({ length: OTP_LENGTH }, (_, i) => (
                    <InputOTPSlot key={i} index={i} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            )}
          />
        </div>
        {codeError ? (
          <p id="code-error" className="text-center text-xs text-destructive">
            {codeError}
          </p>
        ) : (
          <p id="code-hint" className="text-center text-xs text-muted-foreground">
            {t('codeHint')}
          </p>
        )}
      </div>

      <Button type="submit" className="w-full" isLoading={isPending} disabled={isPending}>
        {isPending ? t('verifying') : t('verify')}
      </Button>

      <div className="flex items-center justify-between gap-2 text-sm">
        <Button type="button" variant="ghost" size="sm" onClick={onChangeEmail}>
          <BackIcon className="size-4" aria-hidden />
          {t('changeEmail')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={resend}
          disabled={cooldown > 0 || isResending || isPending}
          isLoading={isResending}
        >
          {cooldown > 0 ? t('resendIn', { seconds: cooldown }) : t('resend')}
        </Button>
      </div>
    </form>
  );
}
