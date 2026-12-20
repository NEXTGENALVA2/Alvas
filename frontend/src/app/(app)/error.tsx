"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { Empty, Page } from "@/components/ui/page";

/** One page broke. The menu and the rest of the app keep working. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <Page>
      <Empty
        title="Something went wrong on this page"
        action={
          <>
            <Button size="sm" onClick={reset}>
              Try again
            </Button>
            <ButtonLink size="sm" variant="quiet" href="/start">
              Go to your start page
            </ButtonLink>
          </>
        }
      >
        Nothing you saved is lost. Try again, and reload the browser if it keeps happening.
      </Empty>
    </Page>
  );
}
