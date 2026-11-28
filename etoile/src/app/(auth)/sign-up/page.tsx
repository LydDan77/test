import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signUp } from "@/features/auth/actions";
import { AuthForm } from "@/features/auth/auth-form";
import { AuthFormSkeleton, AuthScreen } from "@/features/auth/auth-screen";
import { getUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Create an account" };

// The form is rendered at request time, inside <Suspense>, because whether to show it depends
// on the session: someone who is already signed in is sent to Home instead.
export default function SignUpPage() {
  return (
    <AuthScreen
      title="Create an account"
      lead="Three things and you’re in. We’ll set your home clock from this device."
      other={{ question: "Already have an account?", label: "Sign in", href: "/sign-in" }}
    >
      <Suspense fallback={<AuthFormSkeleton fields={3} />}>
        <SignUpForm />
      </Suspense>
    </AuthScreen>
  );
}

async function SignUpForm() {
  // Someone who is already signed in has no use for this page.
  if (await getUser()) redirect("/");
  return <AuthForm action={signUp} mode="sign-up" />;
}
