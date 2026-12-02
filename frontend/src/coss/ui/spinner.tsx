// coss ui registry · MIT; local theme/SPA adapter, see PROVENANCE.md.
import { Loader2Icon } from "lucide-react";
import type React from "react";
import { clsx as cn } from "clsx";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof Loader2Icon>): React.ReactElement {
  return (
    <Loader2Icon
      aria-label="Loading"
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
