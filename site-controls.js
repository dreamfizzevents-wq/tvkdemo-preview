document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target : null
  const opener = target?.closest('[data-dialog-open]')
  if (opener) {
    const dialog = document.getElementById(opener.getAttribute('data-dialog-open'))
    if (dialog instanceof HTMLDialogElement) dialog.showModal()
  }
  if (target?.closest('[data-dialog-close]')) target.closest('dialog')?.close()
  const menuLink = target?.closest('.nv-native-menu a')
  if (menuLink) menuLink.closest('details')?.removeAttribute('open')
})
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
  if (event.target !== dialog) return
  const box = dialog.getBoundingClientRect()
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close()
}))

const indianMobile = /^(?:\+91\s*)?[6-9]\d{9}$/
const demoOtp = '123456'

function otpControls(container) {
  return {
    mobile: container.querySelector('[data-otp-mobile]'),
    send: container.querySelector('[data-otp-send]'),
    step: container.querySelector('[data-otp-step]'),
    code: container.querySelector('[data-otp-code]'),
    verify: container.querySelector('[data-otp-verify]'),
    status: container.querySelector('[data-otp-status]')
  }
}

document.addEventListener('input', event => {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const container = input.closest('.nv-otp-preview')
  if (!container) return
  const { mobile, send, step, code, verify, status } = otpControls(container)
  if (input === mobile) {
    send.disabled = !indianMobile.test(mobile.value.trim())
    step.hidden = true
    code.value = ''
    verify.disabled = true
    status.textContent = ''
  } else if (input === code) {
    verify.disabled = !/^\d{6}$/.test(code.value)
    status.textContent = container.dataset.otpPrompt
  }
})

document.addEventListener('click', event => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest('[data-otp-send], [data-otp-verify]')
  const container = button?.closest('.nv-otp-preview')
  if (!container || button.disabled) return
  const { mobile, send, step, code, verify, status } = otpControls(container)
  if (button === send) {
    if (!indianMobile.test(mobile.value.trim())) return
    step.hidden = false
    code.value = ''
    verify.disabled = true
    status.textContent = container.dataset.otpPrompt
    code.focus()
  } else {
    status.textContent = code.value === demoOtp ? container.dataset.otpSuccess : container.dataset.otpError
  }
})

document.addEventListener('submit', event => {
  if (event.target instanceof HTMLFormElement && event.target.querySelector('.nv-otp-preview')) event.preventDefault()
})
