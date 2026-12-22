import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { BusinessesView } from "./view";

export const metadata = { title: "All Businesses" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <BusinessesView />
    </Suspense>
  );
}
