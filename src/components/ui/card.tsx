import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const cardVariants = cva("rounded-3xl border border-line/70 text-card-foreground", {
  variants: {
    variant: {
      default: "bg-card shadow-hard-sm",
      flat: "bg-card",
      muted: "bg-muted/80",
      ink: "border-transparent bg-foreground text-background shadow-hard-sm",
      primary: "border-transparent bg-primary text-primary-foreground shadow-hard-sm",
      cobalt: "border-transparent bg-secondary text-secondary-foreground shadow-hard-sm",
      lime: "border-transparent bg-lime text-lime-foreground shadow-hard-sm",
      sky: "border-transparent bg-sky text-sky-foreground shadow-hard-sm",
      dashed: "border-dashed border-line bg-transparent",
      none: "border-transparent bg-transparent",
    },
    padding: {
      none: "p-0",
      sm: "p-4",
      default: "p-5 sm:p-6",
      lg: "p-6 sm:p-8",
    },
  },
  defaultVariants: { variant: "default", padding: "default" },
});

export function Card({
  className,
  variant,
  padding,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return <div data-slot="card" className={cn(cardVariants({ variant, padding }), className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("flex flex-col gap-1.5", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return <h3 data-slot="card-title" className={cn("text-lg font-bold leading-tight tracking-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="card-description" className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("", className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-footer" className={cn("flex items-center gap-2", className)} {...props} />;
}
