import { Suspense } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/lib/auth";

// The signed-in app: every page in this folder sits inside the shell (five tabs on a phone, a
// rail from 960 wide). A page renders <Page> for a screen with tabs, or <FlowScaffold> for a
// guided flow, where the tabs step aside. See the design section of AGENTS.md.
//
// A layout is part of the static shell: it reads nothing at request time itself. The check
// that someone is signed in runs inside <Suspense>. src/proxy.ts has already turned away a
// browser with no session cookie; this catches a cookie that no longer names a session. A page
// that loads data calls requireUser("/its/path") itself, which also brings the person back
// here after signing in.

async function SignedInOnly() {
  await requireUser();
  return null;
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <SignedInOnly />
      </Suspense>
      {children}
    </AppShell>
  );
}
