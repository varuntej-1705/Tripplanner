import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-transparent font-sans font-semibold leading-none transition-[transform,box-shadow,background-color,color,opacity,filter] duration-150 ease-out disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-hard-sm hover:brightness-105 active:scale-[0.99]",
        secondary:
          "bg-secondary text-secondary-foreground shadow-hard-sm hover:brightness-105 active:scale-[0.99]",
        lime: "bg-lime text-lime-foreground shadow-hard-sm hover:brightness-105 active:scale-[0.99]",
        sky: "bg-sky text-sky-foreground shadow-hard-sm hover:brightness-105 active:scale-[0.99]",
        outline:
          "border-line bg-card text-card-foreground hover:bg-muted/80 active:scale-[0.99]",
        ghost: "border-transparent bg-transparent text-foreground hover:bg-muted/80 active:scale-[0.99]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-hard-sm hover:brightness-105 active:scale-[0.99]",
        link: "border-transparent bg-transparent px-0 text-primary underline decoration-1 underline-offset-4 hover:opacity-80",
        flat: "bg-primary text-primary-foreground hover:brightness-105 active:scale-[0.99]",
        flatOutline: "border-line/70 bg-card text-card-foreground hover:bg-muted active:scale-[0.99]",
      },
      size: {
        sm: "h-9 gap-1.5 rounded-xl px-3.5 text-[13px]",
        default: "h-11 px-5 text-sm",
        lg: "h-13 rounded-2xl px-7 text-base",
        icon: "size-11 rounded-2xl",
        iconSm: "size-9 rounded-xl",
        iconXs: "size-7 rounded-lg [&_svg]:size-3.5",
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
