import { PageColumn } from "@/components/ui/page-parts";
import { Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";

/** A guest's small screen while it is on its way: its question, then its lines. */
export function GuestScreenLoading({ label }: { label: string }) {
  return (
    <PageColumn pad>
      <Loading label={label}>
        <SkeletonTitle className="mt-16" />
        <SkeletonRows rows={3} className="mt-7" />
      </Loading>
    </PageColumn>
  );
}
