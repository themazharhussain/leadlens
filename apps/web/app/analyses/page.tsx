import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { AnalysesView } from "./view";

export const metadata = { title: "Website Analysis" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <AnalysesView />
    </Suspense>
  );
}
