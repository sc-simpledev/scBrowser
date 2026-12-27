import { App } from './App'
import { applyFunFlags } from './shared/funFlags'
import { mount } from './shared/mount'
import { useFlags } from './state/flags'
import './index.css'

document.documentElement.dataset.platform = window.scb.platform
void window.scb.invoke('flags:get').then((on) => {
  applyFunFlags(on)
  useFlags.setState({ on })
})
window.scb.on('flags:changed', (on) => useFlags.setState({ on }))

mount(<App />)
