import { registerApp } from 'nitro-ui-renderer'
import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { App } from './App'
import { installTransitionDiagnostics } from './diagnostics'
import { globalCSS } from './theme'

// With nitro-ui-cli bundler plugin support (margelo/nitro-ui#927):
//   app.json: "bundler": { "plugins": ["nitrowind/plugin"] }
//   import css from './global.css'
//   const nw = configure({ css, native: nitroWindNative })
const nw = configure({ css: globalCSS, native: nitroWindNative })
installTransitionDiagnostics(nw)
registerApp(App)
