import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";

// /dev/kit/shell: the signed-in shell around two sample pages, to check what the shell does
// when a screen stands alone: the tabs step aside for a guided flow and come back afterwards.
// Not served in production.

export default function KitShellLayout({ children }: LayoutProps<"/dev/kit/shell">) {
  if (process.env.NODE_ENV === "production") notFound();
  return <AppShell>{children}</AppShell>;
}
