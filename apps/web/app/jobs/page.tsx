import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { JobsView } from "./view";

export const metadata = { title: "Job Queue" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <JobsView />
    </Suspense>
  );
}
