import { createWhistleRenderer } from './renderers/whistle.js'
import { createFlagRenderer } from './renderers/flag.js'

export function startIntro({ assetBase, onReady = () => {}, onComplete = () => {} }) {
const $ = selector => document.querySelector(selector)
const gsap = window.gsap
const stage = $('#intro-stage'), hero = $('#site-content'), loader = $('#loader'), curtain = $('#curtain')
const continueButton = $('#continue'), group = $('#loading-content')
const whistleCanvas = $('#whistle-canvas'), whistleFallback = $('#whistle-fallback')
const flagCanvas = $('#flag-canvas'), flagFallback = $('#flag-fallback')
const portrait = $('#portrait-motion'), parts = [...$('#hero-copy').children]
const extras = [$('#hero-header'), $('#hero-disc'), $('#intro-street')]
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = () => motionPreference.matches || new URLSearchParams(location.search).get('motion') === 'reduce'
let phase = 'loading', flag, whistle, timeline, generation = 0, flagReady = false, whistleReady = false, siteReady = false
let lastWidth = innerWidth, completed = false, fallback = false, initTimer, safetyTimer
let cueStarted = false, cueDone = false
const disposers = []
const on = (target, name, listener, options) => { target.addEventListener(name, listener, options); disposers.push(() => target.removeEventListener(name, listener, options)) }
function setPhase(value) { phase = value; stage.dataset.phase = value }
function showWhistleFallback() {
  whistleCanvas.style.opacity = '0'; whistleFallback.style.visibility = 'visible'
  stage.dataset.whistleRenderer = 'still'
}
function showFlagFallback() {
  fallback = true
  gsap.set(flagFallback, { autoAlpha: 1 })
  gsap.set(flagCanvas, { autoAlpha: 0 })
  stage.dataset.flagRenderer = 'still'
  if (['revealing', 'settling'].includes(phase)) finish()
}
function preparePortrait() {
  if (completed) return
  gsap.set(portrait, { clearProps: 'transform' })
  const target = portrait.getBoundingClientRect(), bounds = stage.getBoundingClientRect()
  if (!target.width) return
  // Fit the actual container, including its letterboxing, within the reveal.
  // Its desktop height differs from the image's 4:3 aspect ratio.
  const mobile = bounds.width <= 800
  const maxWidth = bounds.width * (mobile ? .98 : .76)
  const headroom = Math.max(24, bounds.height * .07)
  const availableHeight = bounds.height - headroom - Math.max(24, bounds.height * .04)
  const scale = Math.min(maxWidth / target.width, availableHeight / target.height)
  const width = target.width * scale, height = target.height * scale
  const top = bounds.top + Math.max(headroom, (bounds.height - height) * (mobile ? .54 : .45))
  gsap.set(portrait, { x: bounds.left + (bounds.width - width) / 2 - target.left, y: top - target.top, scale, transformOrigin: '0 0', autoAlpha: 1 })
}
function stopRenderers() { whistle?.pause(); flag?.pause() }
function finish(notify = true) {
  if (completed) return
  completed = true; generation++; clearTimeout(initTimer); clearTimeout(safetyTimer)
  timeline?.kill(); stopRenderers()
  gsap.killTweensOf([curtain, group, ...parts, ...extras, portrait])
  gsap.set(stage, { autoAlpha: 0 })
  gsap.set([portrait, ...parts, ...extras], { clearProps: 'transform,opacity,visibility' })
  hero.inert = false; loader.inert = true; curtain.inert = true
  document.documentElement.classList.remove('intro-running')
  setPhase('complete')
  if (notify) onComplete()
  window.scrollTo({ top: 0, behavior: 'instant' })
  if (stage.contains(document.activeElement)) {
    const heading = $('#motion-heading'); heading.tabIndex = -1; heading.focus({ preventScroll: true })
  }
  whistle?.destroy(); flag?.destroy()
}
function whistleCue() {
  if (completed || cueStarted || !whistleReady) return
  cueStarted = true
  setPhase('vibrating'); stage.dataset.whistleCue = 'playing'
  $('#load-status').textContent = 'விசில் தயாராகிவிட்டது'
  timeline = gsap.timeline({ onComplete: () => {
    if (completed) return
    cueDone = true; stage.dataset.whistleCue = 'complete'
    setPhase('loading'); openCircle()
  } })
  if (!reduced()) {
    timeline.to($('#whistle-frame'), { x: 1.8, y: -.6, rotation: .4, duration: .035, repeat: 17, yoyo: true, ease: 'none' }, .05)
      .to($('#whistle-frame'), { x: 0, y: 0, rotation: 0, duration: .15, ease: 'power2.out' }, .69)
      .to($('.intro-whistle-light'), { opacity: 1, scale: 1.08, duration: .22, yoyo: true, repeat: 1 }, 0)
  }
  timeline.to({}, { duration: reduced() ? .25 : 1 }, 0)
}
function waiting() {
  if (completed) return
  timeline?.kill()
  whistle?.pause()
  if (flag && !fallback && !reduced()) {
    flag.setWind(.19)
    if (!document.hidden) flag.play()
  } else flag?.pause()
  gsap.set(loader, { autoAlpha: 0 })
  gsap.set(curtain, { clipPath: 'none', autoAlpha: 1 })
  gsap.set(continueButton, { autoAlpha: 1 })
  loader.inert = true; curtain.inert = false
  continueButton.disabled = false
  clearTimeout(safetyTimer); setPhase('waiting'); onReady()
  whistle?.destroy()
}
function openCircle() {
  if (phase !== 'loading' || !flagReady || !whistleReady || !cueDone || !siteReady || completed) return
  clearTimeout(initTimer)
  setPhase('entering'); loader.inert = true
  const bounds = stage.getBoundingClientRect(), mark = $('#whistle-frame').getBoundingClientRect(), content = group.getBoundingClientRect()
  const x = mark.left + mark.width / 2 - bounds.left, y = mark.top + mark.height / 2 - bounds.top
  const radius = Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y)) + 8
  gsap.set(group, { transformOrigin: `${x + bounds.left - content.left}px ${y + bounds.top - content.top}px` })
  gsap.set(curtain, { autoAlpha: 1, clipPath: `circle(0px at ${x}px ${y}px)`, zIndex: 10 })
  timeline = gsap.timeline({ onComplete: waiting })
  if (reduced()) {
    timeline.to(group, { autoAlpha: 0, duration: .15 }).set(curtain, { clipPath: 'none', autoAlpha: 0 }).to(curtain, { autoAlpha: 1, duration: .3 })
  } else {
    timeline.to(group, { scale: 0, autoAlpha: 0, duration: .48, ease: 'power3.in' })
      .to(curtain, { clipPath: `circle(${radius}px at ${x}px ${y}px)`, duration: 1.15, ease: 'power3.inOut' }, .42)
  }
}
function reveal() {
  if (phase !== 'waiting' || completed) return
  continueButton.disabled = true; curtain.inert = true
  setPhase('revealing')
  timeline = gsap.timeline({ onComplete: finish })
  if (reduced() || fallback) {
    gsap.set([portrait, ...parts, ...extras], { clearProps: 'transform,opacity,visibility' })
    timeline.to(curtain, { autoAlpha: 0, duration: .4 })
    return
  }
  flag.setWind(.66)
  flag.play()
  const exit = { value: 0 }
  timeline.to(continueButton, { autoAlpha: 0, duration: .22 }, 0)
    .to($('#curtain-copy'), { autoAlpha: 0, duration: .55 }, .3)
    .to(exit, { value: 1, duration: 2.9, ease: 'power3.inOut', onUpdate: () => flag.setExit(exit.value) }, 1.0)
    .call(() => { setPhase('settling') }, [], 2.9)
    .to(portrait, { x: 0, y: 0, scale: 1, duration: 1.45, ease: 'power3.inOut' }, 2.9)
    .to($('#hero-disc'), { autoAlpha: 1, duration: .9 }, 2.95)
    .to($('#hero-header'), { autoAlpha: 1, duration: .7 }, 3.2)
    .to(parts, { autoAlpha: 1, y: 0, duration: .8, stagger: .055, ease: 'power2.out' }, 3.25)
    .to($('#intro-street'), { autoAlpha: 1, duration: .8 }, 3.5)
    .call(() => flag.pause(), [], 3.95)
}

async function start() {
  const token = ++generation
  safetyTimer = setTimeout(() => { if (!completed) finish() }, 20000)
  document.documentElement.classList.add('intro-running')
  window.scrollTo({ top: 0, behavior: 'instant' })
  hero.inert = true; loader.inert = false; curtain.inert = true
  gsap.set(stage, { autoAlpha: 1 }); gsap.set(loader, { autoAlpha: 1 })
  gsap.set(curtain, { autoAlpha: 0 })
  gsap.set(parts, { autoAlpha: 0, y: 18 }); gsap.set(extras, { autoAlpha: 0 })
  preparePortrait()
  on(continueButton, 'click', reveal)
  // A deliberate downward scroll or upward swipe is also a Continue gesture.
  // Only the waiting flag accepts input; the loader and reveal remain uninterrupted.
  let wheelDistance = 0, lastWheelTime = 0, touchStart = null
  on(stage, 'wheel', event => {
    if (phase !== 'waiting' || event.ctrlKey) return
    if (event.deltaY <= 0 || Math.abs(event.deltaX) > event.deltaY) {
      wheelDistance = 0
      return
    }
    event.preventDefault()
    if (event.timeStamp - lastWheelTime > 250) wheelDistance = 0
    lastWheelTime = event.timeStamp
    wheelDistance += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1)
    if (wheelDistance >= 24) reveal()
  }, { passive: false })
  on(stage, 'touchstart', event => {
    const touch = event.touches[0]
    touchStart = phase === 'waiting' && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
  }, { passive: true })
  on(stage, 'touchmove', event => {
    if (phase !== 'waiting' || !touchStart || event.touches.length !== 1) return
    const touch = event.touches[0]
    const distance = touchStart.y - touch.clientY
    if (distance >= 24 && distance > Math.abs(touch.clientX - touchStart.x)) {
      event.preventDefault()
      touchStart = null
      reveal()
    }
  }, { passive: false })
  on(stage, 'touchend', () => { touchStart = null }, { passive: true })
  on(stage, 'touchcancel', () => { touchStart = null }, { passive: true })
  on(flagCanvas, 'renderererror', showFlagFallback)
  const whistleObserver = new MutationObserver(() => {
    if (whistleCanvas.dataset.renderer === 'fallback' || whistleCanvas.dataset.state === 'fallback') showWhistleFallback()
  })
  whistleObserver.observe(whistleCanvas, { attributes: true, attributeFilter: ['data-state', 'data-renderer'] })
  disposers.push(() => whistleObserver.disconnect())
  initTimer = setTimeout(() => { if (!completed && phase === 'loading') $('#load-status').textContent = 'தயாராகிறது… இணையதளத்திற்குச் செல்லலாம்' }, 8000)

  const createWhistle = createWhistleRenderer(whistleCanvas, { src: `${assetBase}whistle.opt.webp`, reducedMotion: reduced(), onComplete: () => {
    if (token !== generation) return
    whistleReady = true; stage.dataset.whistleComplete = 'true'; whistleCue()
  } }).then(renderer => {
    if (token !== generation) { renderer.destroy(); return }
    whistle = renderer
    if (whistleCanvas.dataset.renderer === 'fallback') showWhistleFallback()
    else { whistleCanvas.style.opacity = '1'; stage.dataset.whistleRenderer = 'webgl' }
    if (!document.hidden) whistle.play()
  }).catch(() => {
    if (token !== generation) return
    showWhistleFallback(); whistleReady = true; whistleCue()
  })
  const createFlag = createFlagRenderer(flagCanvas, { desktopSrc: `${assetBase}flag-desktop.opt.webp`, mobileSrc: `${assetBase}flag-mobile.opt.webp`, reducedMotion: reduced(), onError: showFlagFallback }).then(renderer => {
    if (token !== generation) { renderer.destroy(); return }
    flag = renderer; flag.pause(); flag.setExit(0)
    if (flagCanvas.dataset.state === 'fallback') showFlagFallback()
    else { gsap.set(flagFallback, { autoAlpha: 0 }); stage.dataset.flagRenderer = 'webgl' }
    flagReady = true; openCircle()
  }).catch(() => {
    if (token !== generation) return
    showFlagFallback(); flagReady = true; openCircle()
  })
  const prepareSite = Promise.allSettled([$('#leaders').decode(), document.fonts.ready]).then(() => {
    if (token !== generation) return
    preparePortrait(); siteReady = true; openCircle()
  })
  await Promise.allSettled([createWhistle, createFlag, prepareSite])
}

on(document, 'visibilitychange', () => {
  if (completed) return
  if (document.hidden) { timeline?.pause(); stopRenderers() }
  else {
    if (phase === 'loading') whistle?.play()
    if (['waiting', 'revealing', 'settling'].includes(phase) && !reduced() && !fallback) flag?.play()
    timeline?.resume()
  }
})
on(window, 'resize', () => {
  if (completed || Math.abs(innerWidth - lastWidth) < 2) return
  lastWidth = innerWidth
  if (['revealing', 'settling'].includes(phase)) finish()
  else if (phase === 'entering') { preparePortrait(); waiting() }
  else { preparePortrait(); flag?.resize(); whistle?.resize() }
})
on(motionPreference, 'change', () => { if (reduced() && !completed) finish() })
on(window, 'pagehide', () => {
  if (!completed) finish()
  disposers.forEach(dispose => dispose())
})
setPhase('loading')
if (gsap) start().catch(() => finish())
else finish()
return () => {
  finish(false)
  disposers.forEach(dispose => dispose())
}
}
