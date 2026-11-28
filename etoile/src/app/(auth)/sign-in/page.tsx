import type { Metadata } from "next";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signIn } from "@/features/auth/actions";
import { AuthForm } from "@/features/auth/auth-form";
import { AuthFormSkeleton, AuthScreen } from "@/features/auth/auth-screen";
import { getUser, safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

// The page function is the static shell. The form is rendered at request time, inside
// <Suspense>, because it needs request data: the `?next=` target, and whether the visitor is
// already signed in. The hidden `next` field is rendered by the form component itself, so it
// is always part of the form. (Do not stream a single field into a form that is already on the
// page: until React reveals the streamed part, the field is not in the form, and a quick
// submit goes without it.)
export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthScreen title="Sign in" lead="Welcome back. Your trips are where you left them." other={{ question: "New here?", label: "Create an account", href: "/sign-up" }}>
      <Suspense fallback={<AuthFormSkeleton fields={2} />}>
        <SignInForm searchParams={searchParams} />
      </Suspense>
    </AuthScreen>
  );
}

async function SignInForm({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const { next } = await searchParams;
  // Validated here and again in the action: it can only ever be a path on this site.
  const target = safeNextPath(typeof next === "string" ? next : undefined);
  // Someone who is already signed in is sent straight to where they were going.
  if (await getUser()) redirect(target as Route);
  return <AuthForm action={signIn} mode="sign-in" next={target} />;
}
