import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { OpportunitiesView } from "./view";

export const metadata = { title: "Opportunities" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <OpportunitiesView />
    </Suspense>
  );
}
