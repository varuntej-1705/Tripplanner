import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const cardVariants = cva("rounded-2xl border-2 border-line text-card-foreground", {
  variants: {
    variant: {
      default: "bg-card shadow-hard",
      flat: "bg-card",
      muted: "bg-muted/70 shadow-hard-sm",
      ink: "bg-foreground text-background shadow-hard",
      primary: "bg-primary text-primary-foreground shadow-hard",
      cobalt: "bg-secondary text-secondary-foreground shadow-hard",
      lime: "bg-lime text-lime-foreground shadow-hard",
      sky: "bg-sky text-sky-foreground shadow-hard",
      dashed: "border-dashed bg-transparent",
      none: "border-transparent bg-transparent",
    },
    padding: {
      none: "p-0",
      sm: "p-3.5",
      default: "p-5",
      lg: "p-6 sm:p-7",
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
