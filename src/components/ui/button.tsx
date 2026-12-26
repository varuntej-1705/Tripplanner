import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 border-line font-sans font-semibold leading-none transition-[transform,box-shadow,background-color,color,opacity] duration-150 ease-out disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        secondary:
          "bg-secondary text-secondary-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        lime: "bg-lime text-lime-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        sky: "bg-sky text-sky-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        outline:
          "bg-card text-card-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard hover:bg-muted/60 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        ghost: "border-transparent bg-transparent text-foreground hover:bg-muted active:translate-y-px",
        destructive:
          "bg-destructive text-destructive-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-[2px] active:translate-y-[2px] active:shadow-none",
        link: "border-transparent bg-transparent px-0 text-secondary underline decoration-2 underline-offset-4 hover:decoration-primary",
        flat: "bg-primary text-primary-foreground hover:brightness-105 active:translate-y-px",
        flatOutline: "bg-card text-card-foreground hover:bg-muted active:translate-y-px",
      },
      size: {
        sm: "h-9 gap-1.5 rounded-lg px-3 text-[13px]",
        default: "h-11 px-5 text-sm",
        lg: "h-13 rounded-2xl px-7 text-base",
        icon: "size-11",
        iconSm: "size-9 rounded-lg",
        iconXs: "size-7 rounded-lg border-[1.5px] [&_svg]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
