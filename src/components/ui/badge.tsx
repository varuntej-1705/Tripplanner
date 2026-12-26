import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border-2 border-line px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase leading-5 tracking-wider",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        lime: "bg-lime text-lime-foreground",
        sky: "bg-sky text-sky-foreground",
        sun: "bg-sun text-sun-foreground",
        outline: "bg-card text-foreground",
        muted: "border-transparent bg-muted text-muted-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        ghost: "border-transparent bg-transparent px-1.5 text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
