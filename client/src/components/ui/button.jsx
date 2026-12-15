// Adapted from shadcn/ui New York v4. See public/licenses/shadcn-license.md.
import { cva } from 'class-variance-authority'
import { clsx as cn } from 'clsx'
import { Slot } from '@radix-ui/react-slot'

const buttonVariants = cva('rm-button', {
  variants: {
    variant: { default: 'rm-solid', ghost: 'rm-ghost', outline: 'rm-outline' },
    size: { default: 'rm-md', lg: 'rm-lg', icon: 'rm-icon' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
})

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
