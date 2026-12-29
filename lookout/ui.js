const main = document.querySelector('main')
const notice = document.querySelector('#notice')
let isZh = false
const t = (cn, en) => (isZh ? cn : en)
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  Object.assign(node, attrs)
  node.append(...children)
  return node
}
async function run(fn) {
  try {
    const { context } = await (await fetch('/app-context')).json()
    isZh = /^zh-(CN|Hans)/i.test(context.uiLocale ?? context.locale)
    document.documentElement.lang = isZh ? 'zh-CN' : 'en'
    await fn()
  } catch (e) {
    showError(e)
  }
}
function showError(e) {
  notice.textContent =
    t('操作未确认，请刷新并检查任务或权限。', 'Unconfirmed. Refresh and check task or permissions.') +
    ' ' +
    (e.code || '')
}
