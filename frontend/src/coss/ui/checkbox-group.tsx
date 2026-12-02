// coss ui registry · MIT: https://coss.com/ui/r/checkbox-group.json
// Original SHA-256: f78494035296e12c0ff602022338bb8f37a46f3a15647b53f0b2e8ac6c97f45e; colours and layout use Macro tokens.

import { CheckboxGroup as CheckboxGroupPrimitive } from "@base-ui/react/checkbox-group";
import type React from "react";
import { clsx as cn } from "clsx";

export function CheckboxGroup({
  className,
  ...props
}: CheckboxGroupPrimitive.Props): React.ReactElement {
  return (
    <CheckboxGroupPrimitive
      className={cn("compute-picks", className)}
      {...props}
    />
  );
}

export { CheckboxGroupPrimitive };
