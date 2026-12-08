import { Suspense } from "react";
import { DealView, LoadingDeal, Shell } from "@/components/deal-view";

// The deal id is runtime data: stream it in behind a Suspense boundary so the
// rest of the page shell can be prerendered.
export default function DealPage({ params }: PageProps<"/deals/[id]">) {
  return (
    <Suspense
      fallback={
        <Shell>
          <LoadingDeal />
        </Shell>
      }
    >
      {params.then(({ id }) => (
        <DealView idParam={id} />
      ))}
    </Suspense>
  );
}
