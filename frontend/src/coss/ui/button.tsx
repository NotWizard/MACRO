// coss ui registry · MIT; local theme/SPA adapter, see PROVENANCE.md.
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { clsx as cn } from "clsx";
import { Spinner } from "./spinner";

export const buttonVariants = cva("coss-action relative gap-1.5", { defaultVariants: { size: "default", variant: "outline" }, variants: { size: { default: "", sm: "", xs:"", lg:"", icon:"w-8 p-1", "icon-xs":"w-6 p-1", "icon-sm":"w-7 p-1", "icon-lg":"w-10 p-1" }, variant: {"default":"coss-primary","destructive":"text-down","destructive-outline":"text-down","ghost":"","link":"","outline":"","secondary":""} } });

export interface ButtonProps extends useRender.ComponentProps<"button"> {
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  render,
  children,
  loading = false,
  disabled: disabledProp,
  ...props
}: ButtonProps): React.ReactElement {
  const isDisabled: boolean = Boolean(loading || disabledProp);
  const typeValue: React.ButtonHTMLAttributes<HTMLButtonElement>["type"] =
    render ? undefined : "button";

  const defaultProps = {
    children: (
      <>
        {children}
        {loading && (
          <Spinner
            className="pointer-events-none absolute"
            data-slot="button-loading-indicator"
          />
        )}
      </>
    ),
    className: cn(buttonVariants({ className, size, variant })),
    "aria-disabled": loading || undefined,
    "data-loading": loading ? "" : undefined,
    "data-slot": "button",
    disabled: isDisabled,
    type: typeValue,
  };

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(defaultProps, props),
    render,
  });
}
