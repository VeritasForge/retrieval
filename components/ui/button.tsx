"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground uppercase tracking-wider shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary),transparent_60%),0_0_10px_color-mix(in_oklab,var(--primary),transparent_55%)] hover:bg-primary/90 hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary),transparent_40%),0_0_18px_color-mix(in_oklab,var(--primary),transparent_30%),0_0_36px_color-mix(in_oklab,var(--primary),transparent_60%)] [a]:hover:bg-primary/90",
        outline:
          "border-primary/40 bg-transparent text-primary uppercase tracking-wider hover:bg-primary/10 hover:text-primary hover:shadow-[0_0_12px_color-mix(in_oklab,var(--primary),transparent_55%)] aria-expanded:bg-primary/10 aria-expanded:text-primary dark:border-primary/50 dark:bg-transparent dark:hover:bg-primary/15",
        secondary:
          "bg-secondary text-secondary-foreground uppercase tracking-wider shadow-[0_0_0_1px_color-mix(in_oklab,var(--destructive),transparent_70%),0_0_10px_color-mix(in_oklab,var(--destructive),transparent_70%)] hover:bg-secondary/85 hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--destructive),transparent_55%),0_0_18px_color-mix(in_oklab,var(--destructive),transparent_55%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "text-foreground/85 hover:bg-primary/10 hover:text-primary aria-expanded:bg-primary/10 aria-expanded:text-primary dark:hover:bg-primary/15",
        destructive:
          "bg-destructive/15 text-destructive uppercase tracking-wider shadow-[0_0_10px_color-mix(in_oklab,var(--destructive),transparent_65%)] hover:bg-destructive/25 hover:shadow-[0_0_18px_color-mix(in_oklab,var(--destructive),transparent_45%)] focus-visible:border-destructive/40 focus-visible:ring-destructive/30 dark:bg-destructive/25 dark:hover:bg-destructive/35 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline hover:text-secondary-foreground",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
