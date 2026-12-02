import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod/v4";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, Navigate } from "react-router";
import { BookOpen, CircleAlert, Info, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { DockeeperLogo } from "@/components/dockeeper-logo";
import { useHealth } from "@/hooks/use-settings";
import { ApiRequestError, authApi } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";

const loginSchema = z.object({
	email: z.email("Enter a valid email address"),
	password: z.string().min(1, "Password is required"),
});

type LoginForm = z.infer<typeof loginSchema>;

const MIN_NEW_PASSWORD = 8;

const fieldClassName =
	"h-10 rounded-lg bg-background px-3 text-sm focus-visible:ring-0 focus-visible:aria-invalid:border-destructive";

interface LoginFailure {
	message: string;
	wrongCredentials: boolean;
}

function describeFailure(err: unknown, firstRun: boolean): LoginFailure {
	if (err instanceof ApiRequestError) {
		if (err.status === 429) {
			return { message: "Too many attempts. Try again later.", wrongCredentials: false };
		}
		if (!firstRun && (err.status === 400 || err.status === 401)) {
			return { message: "Wrong email or password.", wrongCredentials: true };
		}
		return { message: err.message, wrongCredentials: false };
	}
	return { message: "An unexpected error occurred", wrongCredentials: false };
}

function Note({ children }: { children: React.ReactNode }) {
	return (
		<p className="flex items-start gap-2 text-xs/[17px] text-subtle">
			<Info className="mt-px size-[13px] shrink-0" aria-hidden />
			<span>{children}</span>
		</p>
	);
}

export default function LoginPage() {
	const { isAuthenticated, login } = useAuthStore();
	const [failure, setFailure] = useState<LoginFailure | null>(null);
	const [needsSetup, setNeedsSetup] = useState(false);
	const errorId = useId();
	const passwordErrorId = useId();
	const { data: health } = useHealth();
	const version = health?.version;

	useEffect(() => {
		authApi
			.status()
			.then((s) => setNeedsSetup(s.needs_setup))
			.catch(() => {});
	}, []);

	const {
		register,
		handleSubmit,
		setError,
		formState: { errors, isSubmitting },
	} = useForm<LoginForm>({
		resolver: zodResolver(loginSchema),
	});

	if (isAuthenticated) {
		return <Navigate to="/" replace />;
	}

	const onSubmit = async (data: LoginForm) => {
		setFailure(null);
		if (needsSetup && data.password.length < MIN_NEW_PASSWORD) {
			setError("password", { message: "Use at least 8 characters." }, { shouldFocus: true });
			return;
		}
		try {
			await login(data.email, data.password);
		} catch (err) {
			setFailure(describeFailure(err, needsSetup));
		}
	};

	const submitLabel = needsSetup ? "Create account" : "Sign in";
	const passwordInvalid = !!errors.password || !!failure?.wrongCredentials;
	const passwordDescribedBy =
		[failure ? errorId : null, errors.password ? passwordErrorId : null]
			.filter(Boolean)
			.join(" ") || undefined;

	return (
		<div className="flex min-h-screen flex-col items-center justify-center gap-[28px] bg-background px-4 py-8">
			<div className="flex items-center gap-[10px]">
				<DockeeperLogo size={28} aria-hidden />
				<span className="text-[22px] font-semibold tracking-[-0.4px] text-foreground">
					dockeeper
				</span>
			</div>

			<div className="flex w-full max-w-[400px] flex-col gap-[20px] rounded-[14px] border border-border bg-card p-[28px]">
				<div className="flex flex-col gap-[6px]">
					{needsSetup && (
						<span className="inline-flex w-fit items-center gap-[5px] rounded-md bg-primary/12 px-2 py-[3px] text-[11px] font-semibold text-primary">
							<Sparkles className="size-3" aria-hidden />
							First run
						</span>
					)}
					<h1 className="text-xl font-semibold tracking-[-0.3px] text-foreground">
						{needsSetup ? "Create the admin account" : "Sign in"}
					</h1>
					<p className="text-[13px] text-muted-foreground">
						{needsSetup
							? "Nobody has signed in to this manager yet."
							: "Sign in to manage your containers"}
					</p>
				</div>

				<form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-[20px]" noValidate>
					{failure && (
						<div
							id={errorId}
							role="alert"
							className="flex items-center gap-[10px] rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2.5 text-[13px] text-foreground"
						>
							<CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden />
							<span>{failure.message}</span>
						</div>
					)}

					<div className="flex flex-col gap-[6px]">
						<label htmlFor="email" className="text-[13px] font-medium text-muted-foreground">
							Email
						</label>
						<Input
							id="email"
							type="email"
							placeholder="admin@example.com"
							autoComplete="email"
							className={fieldClassName}
							aria-invalid={!!errors.email}
							{...register("email")}
						/>
						{errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
					</div>

					<div className="flex flex-col gap-[6px]">
						<label htmlFor="password" className="text-[13px] font-medium text-muted-foreground">
							Password
						</label>
						<PasswordInput
							id="password"
							placeholder={needsSetup ? "choose a strong password" : undefined}
							autoComplete={needsSetup ? "new-password" : "current-password"}
							className={fieldClassName}
							aria-invalid={passwordInvalid}
							aria-describedby={passwordDescribedBy}
							{...register("password")}
						/>
						{errors.password && (
							<p id={passwordErrorId} className="text-xs text-destructive">
								{errors.password.message}
							</p>
						)}
					</div>

					<Button type="submit" disabled={isSubmitting} aria-label={submitLabel} className="w-full">
						{isSubmitting ? <Loader2 className="animate-spin" aria-hidden /> : submitLabel}
					</Button>

					{failure?.wrongCredentials && (
						<Note>After too many failed tries, sign-in pauses for a while.</Note>
					)}
					{needsSetup && (
						<Note>This account can do everything. Add more people later in Settings › Users.</Note>
					)}
				</form>
			</div>

			<div className="flex items-center gap-[14px] text-xs">
				{version ? (
					<>
						<span className="text-subtle">Dockeeper {version}</span>
						<span className="size-[3px] rounded-full bg-subtle" aria-hidden />
					</>
				) : null}
				<Link
					to="/docs"
					className="inline-flex items-center gap-[5px] rounded-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
				>
					<BookOpen className="size-3" aria-hidden />
					API docs
				</Link>
			</div>
		</div>
	);
}
