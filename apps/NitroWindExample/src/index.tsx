import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { registerApp } from 'nitro-ui-renderer'
import { App } from './App'
import { installTransitionDiagnostics } from './diagnostics'
import { themes, variables } from './theme'

const nw = configure({ variables, themes, native: nitroWindNative })
installTransitionDiagnostics(nw)
registerApp(App)
