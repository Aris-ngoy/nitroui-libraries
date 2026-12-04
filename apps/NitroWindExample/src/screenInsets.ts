import { Platform } from 'nitro-ui-core'
import { type EdgeInsets, useRootContext, useSafeAreaInsets } from 'nitro-ui-renderer'
import { useMemo, useSyncExternalStore } from 'react'

export type ScreenInsets = {
  /** Top padding for the screen's root `View`. */
  readonly rootTop: number
  /** Top inset still to add to the scroll content's padding. */
  readonly contentTop: number
  readonly bottom: number
}

/**
 * Safe-area padding for a screen without a header: a root `View` around a `ScrollView`.
 *
 * Android 15 and later draw edge to edge and paint nothing behind the status bar. On Android the
 * root takes the top inset, so content can't scroll under the clock, and the root's background
 * fills the status bar. Without edge to edge the top inset is 0. iOS keeps the inset inside the
 * scroll content, as before.
 */
export const useScreenInsets: () => ScreenInsets =
  Platform.OS === 'android' ? useAndroidScreenInsets : useIosScreenInsets

function useIosScreenInsets(): ScreenInsets {
  const insets = useSafeAreaInsets()
  return { rootTop: 0, contentTop: insets.top, bottom: insets.bottom }
}

function useAndroidScreenInsets(): ScreenInsets {
  const insets = useEmittedSafeAreaInsets()
  return { rootTop: insets.top, contentTop: 0, bottom: insets.bottom }
}

/**
 * Like `useSafeAreaInsets()`, but it renders only the insets the controller emits.
 *
 * As of nitro-ui-renderer 0.2.1, `useSafeAreaInsets()` reads `view.safeAreaInsets` on every
 * render. On Android, while a pushed screen covers a stack screen, that getter measures the hidden
 * view under the stack's header and returns a top of 0. The controller emits nothing then, nor
 * when the screen is shown again, so a render while covered, such as a download progress update,
 * leaves the screen with a top of 0 after the pop.
 */
function useEmittedSafeAreaInsets(): EdgeInsets {
  const viewController = useRootContext()
  const store = useMemo(() => {
    let insets = viewController.view.safeAreaInsets
    return {
      getSnapshot: () => insets,
      subscribe: (onChange: () => void) => {
        // The controller can emit between the first render and this subscription. React compares
        // the snapshot again once subscribed.
        insets = viewController.view.safeAreaInsets
        const subscription = viewController.addOnSafeAreaInsetsChangedListener((next) => {
          insets = next
          onChange()
        })
        return subscription.remove
      },
    }
  }, [viewController])
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}
