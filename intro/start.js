import { startIntro } from './runtime.js'

function ready() {
  const root = document.documentElement
  if (!root.classList.contains('intro-pending') || root.dataset.introBoot === 'expired') return
  const stage = document.getElementById('intro-stage')
  const base = new URL('../assets/intro/', import.meta.url).href
  stage.hidden = false
  const script = document.createElement('script')
  script.src = new URL('./vendor/gsap.min.js', import.meta.url).href
  script.async = true
  let dispose
  const restore = () => {
    root.classList.remove('intro-pending', 'intro-running')
    stage.hidden = true
    document.getElementById('site-content').inert = false
    window.dispatchEvent(new Event('nv:intro-started'))
  }
  script.onload = () => {
    if (root.dataset.introBoot === 'expired') return
    try {
      dispose = startIntro({ assetBase: base, onReady: () => {}, onComplete: restore })
      root.classList.remove('intro-pending')
      root.dataset.introBoot = 'started'
      window.dispatchEvent(new Event('nv:intro-started'))
    } catch { restore() }
  }
  script.onerror = restore
  document.head.append(script)
  window.addEventListener('pagehide', () => { dispose?.(); restore() }, { once: true })
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true })
else ready()
