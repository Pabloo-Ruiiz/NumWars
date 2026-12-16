// Pestañas accesibles (role="tablist"): clic y flechas izquierda/derecha.

export function mountTabs(tablist, onChange) {
  const tabs = [...tablist.querySelectorAll('[role="tab"]')]

  function select(tab) {
    for (const t of tabs) {
      const active = t === tab
      t.setAttribute('aria-selected', String(active))
      t.tabIndex = active ? 0 : -1
    }
    onChange(tab.dataset.tab)
  }

  tabs.forEach((tab, i) => {
    tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1
    tab.addEventListener('click', () => select(tab))
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
      next.focus()
      select(next)
    })
  })
}
