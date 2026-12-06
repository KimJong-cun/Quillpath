export function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function button(label, action, className) {
  const control = element('button', className, label)
  control.type = 'button'
  control.addEventListener('click', action)
  return control
}

export function decisionLabel(choice) {
  return { accept: '已接受', reject: '已拒绝', pending: '待审阅' }[choice]
}

export function changeCard(title, decide, supported = true) {
  const card = element('section', 'change')
  card.setAttribute('aria-label', title)
  const header = element('div', 'changebar')
  const actions = element('div', 'actions')
  const body = element('div', 'change-body')
  header.append(element('h4', '', title), actions)
  card.append(header, body)

  function update(choice) {
    if (!supported) {
      actions.replaceChildren(element('span', 'muted', '引擎暂不支持审阅此项'))
    } else if (choice) {
      actions.replaceChildren(element('span', 'decision', decisionLabel(choice)), button('撤销', () => decide(null)))
    } else {
      actions.replaceChildren(button('接受', () => decide('accept'), 'accept'), button('拒绝', () => decide('reject'), 'reject'))
    }
    card.classList.toggle('change--accept', choice === 'accept')
    card.classList.toggle('change--reject', choice === 'reject')
  }

  update(null)
  return { card, body, update }
}

export function updateReviewStatus(status, count, decisions) {
  const accepted = [...decisions.values()].filter((choice) => choice === 'accept').length
  status.textContent = `${count} 处改动 · 已接受 ${accepted} · 已拒绝 ${decisions.size - accepted}`
}
