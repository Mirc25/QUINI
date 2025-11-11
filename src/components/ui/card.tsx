import * as React from 'react'

export function Card({ className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={
        'rounded-xl border border-neutral-800 bg-neutral-900/80 shadow-sm ' +
        'transition hover:border-neutral-700 ' +
        className
      }
      {...props}
    />
  )
}

export function CardHeader({ className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={'px-4 py-3 ' + className} {...props} />
}

export function CardTitle({ className = '', ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={'text-lg font-semibold text-neutral-100 ' + className} {...props} />
}

export function CardDescription({ className = '', ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={'text-sm text-neutral-400 ' + className} {...props} />
}

export function CardContent({ className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={'px-4 pb-4 ' + className} {...props} />
}

export function CardFooter({ className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={'px-4 pt-3 ' + className} {...props} />
}