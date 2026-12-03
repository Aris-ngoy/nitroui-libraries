import { describe, expect, test } from 'bun:test'
import { cn } from '../src/core'

describe('cn()', () => {
  test('joins strings, skips falsy values, and flattens nested arrays', () => {
    expect(cn()).toBe('')
    expect(cn(false, null, undefined, 0, '')).toBe('')
    expect(cn('p-4', false, null, ['bg-white', [undefined, 'rounded-lg']], 0)).toBe('p-4 bg-white rounded-lg')
    expect(cn('  p-4   bg-white\t\nrounded-lg  ')).toBe('p-4 bg-white rounded-lg')
  })

  test('deduplicates same-group utilities keeping the last one', () => {
    expect(cn('p-4', 'p-2')).toBe('p-2')
    expect(cn('bg-white', 'bg-black')).toBe('bg-black')
    expect(cn('text-sm', 'text-lg')).toBe('text-lg')
    expect(cn('text-red-500', 'text-blue-500')).toBe('text-blue-500')
    expect(cn('text-left', 'text-center')).toBe('text-center')
    expect(cn('flex-row', 'flex-col')).toBe('flex-col')
    expect(cn('border-2', 'border-4')).toBe('border-4')
    expect(cn('border-red-500', 'border-blue-500')).toBe('border-blue-500')
    expect(cn('shadow-sm', 'shadow-lg')).toBe('shadow-lg')
    expect(cn('shadow-red-500', 'shadow-blue-500')).toBe('shadow-blue-500')
    expect(cn('!p-4', 'p-2')).toBe('p-2')
    expect(cn('p-4', '!p-2')).toBe('!p-2')
  })

  test('preserves non-conflicting utilities that share a prefix', () => {
    expect(cn('text-lg', 'text-red-500', 'text-center')).toBe('text-lg text-red-500 text-center')
    expect(cn('border-2', 'border-red-500')).toBe('border-2 border-red-500')
    expect(cn('shadow-md', 'shadow-red-500')).toBe('shadow-md shadow-red-500')
    expect(cn('flex', 'flex-row', 'flex-wrap', 'flex-1')).toBe('flex flex-row flex-wrap flex-1')
    expect(cn('rounded-t-lg', 'rounded-bl-lg')).toBe('rounded-t-lg rounded-bl-lg')
    expect(cn('text-[15px]', 'text-[#ff0]')).toBe('text-[15px] text-[#ff0]')
    expect(cn('text-(length:--size)', 'text-(color:--ink)')).toBe('text-(length:--size) text-(color:--ink)')
    expect(cn('border-[2px]', 'border-[#fff]')).toBe('border-[2px] border-[#fff]')
  })

  test('shorthand after longhand removes overridden earlier utilities', () => {
    expect(cn('px-4', 'p-2')).toBe('p-2')
    expect(cn('pt-4', 'py-2')).toBe('py-2')
    expect(cn('pr-4', 'px-2')).toBe('px-2')
    expect(cn('pt-4', 'pl-6', 'py-2')).toBe('pl-6 py-2')
    expect(cn('mx-4', 'm-2')).toBe('m-2')
    expect(cn('mt-4', 'my-2')).toBe('my-2')
    expect(cn('gap-x-4', 'gap-y-2', 'gap-3')).toBe('gap-3')
    expect(cn('w-10', 'h-10', 'size-4')).toBe('size-4')
    expect(cn('top-2', 'left-4', 'inset-0')).toBe('inset-0')
    expect(cn('flex-none', 'flex-1')).toBe('flex-1')
    expect(cn('grow-0', 'flex-1')).toBe('flex-1')
    expect(cn('shrink-0', 'flex-none')).toBe('flex-none')
    expect(cn('flex-1', 'flex-none')).toBe('flex-none')
    expect(cn('scale-x-50', 'scale-y-75', 'scale-100')).toBe('scale-100')
    expect(cn('translate-x-4', 'translate-y-2', 'translate-1')).toBe('translate-1')
    expect(cn('rounded-t-lg', 'rounded-md')).toBe('rounded-md')
    expect(cn('bg-linear-to-r from-red-500 via-white to-blue-500', 'bg-white')).toBe('bg-white')
    expect(cn('bg-white', 'bg-linear-to-r from-red-500 to-blue-500')).toBe('bg-linear-to-r from-red-500 to-blue-500')
    expect(cn('text-lg/7', 'text-sm')).toBe('text-sm')
    expect(cn('leading-8', 'text-sm')).toBe('text-sm')
  })

  test('longhand after shorthand preserves both', () => {
    expect(cn('p-4', 'px-2')).toBe('p-4 px-2')
    expect(cn('m-4', 'mt-2')).toBe('m-4 mt-2')
    expect(cn('gap-4', 'gap-x-2')).toBe('gap-4 gap-x-2')
    expect(cn('flex-1', 'grow-0')).toBe('flex-1 grow-0')
    expect(cn('scale-100', 'scale-x-50')).toBe('scale-100 scale-x-50')
    expect(cn('text-sm', 'leading-8')).toBe('text-sm leading-8')
    expect(cn('text-lg/7', 'leading-8')).toBe('text-lg/7 leading-8')
  })

  test('preserves utilities under different variants and deduplicates under the same variant', () => {
    expect(cn('p-4', 'md:p-2')).toBe('p-4 md:p-2')
    expect(cn('px-4', 'md:p-2')).toBe('px-4 md:p-2')
    expect(cn('md:p-4', 'md:p-2')).toBe('md:p-2')
    expect(cn('md:px-4', 'md:p-2')).toBe('md:p-2')
    expect(cn('bg-linear-to-r from-red-500 to-blue-500', 'dark:bg-zinc-900')).toBe(
      'bg-linear-to-r from-red-500 to-blue-500 dark:bg-zinc-900',
    )
    expect(cn('dark:md:p-4', 'md:dark:p-2')).toBe('md:dark:p-2')
    expect(cn('dark:bg-black', 'light:bg-white', 'dark:bg-zinc-900')).toBe('light:bg-white dark:bg-zinc-900')
  })

  test('preserves unknown and custom tokens in order', () => {
    expect(cn('custom-a', 'p-4', 'custom-b', 'p-2')).toBe('custom-a custom-b p-2')
    expect(cn('my-card', 'hover:bg-red-500', 'p-4')).toBe('my-card hover:bg-red-500 p-4')
    expect(cn('p-4', 'p-not-a-size')).toBe('p-4 p-not-a-size')
  })
})
