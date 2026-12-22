import Link from "next/link";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      description="That page doesn't exist. It may have been a business or report that was deleted."
      action={<Button asChild><Link href="/">Back to the dashboard</Link></Button>}
    />
  );
}
