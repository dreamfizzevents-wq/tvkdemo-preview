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
