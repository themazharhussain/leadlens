import { Suspense } from "react";
import { LoadingRows } from "@/components/states";
import { OutreachView } from "./view";

export const metadata = { title: "Outreach Drafts" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <OutreachView />
    </Suspense>
  );
}
