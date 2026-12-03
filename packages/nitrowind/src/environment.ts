/** NitroUI-backed runtime environment. Kept apart from core.ts so tests can run without native modules. */

import { Platform as NitroPlatform } from 'nitro-ui-core'
import {
  Appearance,
  List,
  type ListenerSubscription,
  MaskedView,
  ScrollView,
  TextInput,
  type ViewController,
  ViewControllerContext,
} from 'nitro-ui-renderer'
import { useContext } from 'react'
import { setDefaultEnvironment } from './core'
import { registerComponent } from './transform'
import type { ColorScheme, NitroWindEnvironment, Unsubscribe, ViewportSize } from './types'

export function createNitroUIEnvironment(): NitroWindEnvironment {
  let activeController: ViewController | undefined
  let cachedViewport: ViewportSize | undefined
  let nativeSizeSub: ListenerSubscription | undefined
  const viewportListeners = new Set<(size: ViewportSize) => void>()

  function toViewportSize(width: number, height: number): ViewportSize {
    if (cachedViewport && cachedViewport.width === width && cachedViewport.height === height) {
      return cachedViewport
    }
    cachedViewport = Object.freeze({ width, height })
    return cachedViewport
  }

  function emitViewport(width: number, height: number): void {
    const next = toViewportSize(width, height)
    for (const listener of [...viewportListeners]) listener(next)
  }

  function attachNativeSizeListener(controller: ViewController): void {
    nativeSizeSub?.remove()
    nativeSizeSub = controller.addOnSizeChangedListener((size) => {
      emitViewport(size.width, size.height)
    })
  }

  function bindController(controller: ViewController): void {
    if (controller === activeController) return
    activeController = controller
    if (viewportListeners.size > 0) {
      attachNativeSizeListener(controller)
      const frame = controller.view.getFrame()
      const prev = cachedViewport
      const next = toViewportSize(frame.width, frame.height)
      if (next !== prev) {
        queueMicrotask(() => {
          for (const listener of [...viewportListeners]) listener(next)
        })
      }
    }
  }

  return {
    // Release bundles inline `Platform.OS`, so this is a constant there.
    platform: NitroPlatform.OS,
    getColorScheme(): ColorScheme {
      return Appearance.getColorScheme()
    },
    setColorScheme(colorScheme: ColorScheme | 'auto'): void {
      Appearance.setColorScheme(colorScheme)
    },
    subscribeColorScheme(listener: (colorScheme: ColorScheme) => void): Unsubscribe {
      const subscription = Appearance.addOnColorSchemeChangedListener(listener)
      return () => subscription.remove()
    },
    getViewportSize(): ViewportSize | undefined {
      if (!activeController) return undefined
      const frame = activeController.view.getFrame()
      return toViewportSize(frame.width, frame.height)
    },
    subscribeViewportSize(listener: (size: ViewportSize) => void): Unsubscribe {
      viewportListeners.add(listener)
      if (activeController && !nativeSizeSub) {
        attachNativeSizeListener(activeController)
      }
      return () => {
        viewportListeners.delete(listener)
        if (viewportListeners.size === 0) {
          nativeSizeSub?.remove()
          nativeSizeSub = undefined
        }
      }
    },
    useRoot(): void {
      const controller = useContext(ViewControllerContext)
      if (controller && controller !== activeController) {
        bindController(controller)
      }
    },
    native: undefined,
  }
}

let registered = false

export function registerNitroUIEnvironment(): void {
  if (registered) return
  registered = true
  setDefaultEnvironment(createNitroUIEnvironment())
  registerComponent(ScrollView)
  registerComponent(TextInput)
  registerComponent(MaskedView)
  registerComponent(List, { contentPaddingClassName: { edgeInsets: 'contentPadding' } })
}
