import * as React from 'react'

export function Table({ className = '', ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <table className={'w-full text-sm text-neutral-200 ' + className} {...props} />
  )
}

export function TableHeader({ className = '', ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead className={'bg-neutral-800 text-neutral-300 ' + className} {...props} />
  )
}

export function TableBody({ className = '', ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={className} {...props} />
}

export function TableRow({ className = '', ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr className={'border-t border-neutral-800 hover:bg-neutral-800/60 ' + className} {...props} />
  )
}

export function TableHead({ className = '', ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={'px-3 py-2 text-left font-medium ' + className} {...props} />
}

export function TableCell({ className = '', ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={'px-3 py-2 ' + className} {...props} />
}

export function TableCaption({ className = '', ...props }: React.HTMLAttributes<HTMLTableCaptionElement>) {
  return <caption className={'px-3 py-2 text-xs text-neutral-400 ' + className} {...props} />
}