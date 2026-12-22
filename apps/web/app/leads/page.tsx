import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { LeadsView } from "./view";

export const metadata = { title: "Qualified Leads" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <LeadsView />
    </Suspense>
  );
}
