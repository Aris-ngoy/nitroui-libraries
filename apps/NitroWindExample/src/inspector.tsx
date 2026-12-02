/** @jsxImportSource nitrowind */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { TapGestureRecognizer, Text, View, type ViewSpec } from 'nitro-ui-renderer'
import { cn } from 'nitrowind'

export interface InspectedElement {
  label: string
  tab: string
  className: string
}

interface InspectorContextValue {
  selected: InspectedElement | null
  select: (element: InspectedElement) => void
}

const InspectorContext = createContext<InspectorContextValue>({
  selected: null,
  select: () => {},
})

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<InspectedElement | null>(null)
  const select = useCallback((element: InspectedElement) => {
    setSelected(element)
  }, [])
  const value = useMemo(() => ({ selected, select }), [selected, select])
  return <InspectorContext.Provider value={value}>{children}</InspectorContext.Provider>
}

export function useInspector(): InspectorContextValue {
  return useContext(InspectorContext)
}

/** Tap gesture recognizers for `gestureRecognizers`. `onTap` receives the tapped view. */
export function useTap(onTap: (view: ViewSpec) => void) {
  const callbackRef = useRef(onTap)
  callbackRef.current = onTap
  return useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = (_recognizer, view) => callbackRef.current(view)
    return [gesture]
  }, [])
}

export function ClassCaption({ className, active = false }: { className: string; active?: boolean }) {
  return (
    <View
      className={cn(
        'self-start rounded-md px-2 py-0.5',
        active ? 'bg-indigo-100 dark:bg-indigo-950' : 'bg-zinc-200/70 dark:bg-zinc-800',
      )}
    >
      <Text
        className={cn(
          'text-[11px]',
          active ? 'text-indigo-700 dark:text-indigo-300' : 'text-zinc-600 dark:text-zinc-400',
        )}
      >
        {className}
      </Text>
    </View>
  )
}

export interface DemoBlockProps {
  label: string
  tab: string
  className: string
  /** Optional extra className for the outer DemoBlock wrapper (e.g. `flex-1`). */
  containerClassName?: string
  /** Set when the child already owns its own TapGestureRecognizer and calls `select` itself. */
  handlesTap?: boolean
  onTap?: () => void
  children: ReactNode
}

export function DemoBlock({
  label,
  tab,
  className,
  containerClassName,
  handlesTap = false,
  onTap,
  children,
}: DemoBlockProps) {
  const { selected, select } = useInspector()
  const active = selected?.label === label && selected?.tab === tab
  const tap = useTap(() => {
    select({ label, tab, className })
    onTap?.()
  })

  return (
    <View
      gestureRecognizers={handlesTap ? undefined : tap}
      className={cn('gap-1.5', containerClassName)}
    >
      {children}
      <ClassCaption className={className} active={active} />
    </View>
  )
}
