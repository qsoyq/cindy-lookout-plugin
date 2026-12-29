run(async () => {
  const prefs = await (await fetch('/kv')).json()
  function select(key) {
    const field = el('select')
    for (const value of [10, 30, 60]) field.add(new Option(String(value), String(value)))
    field.value = String([10, 30, 60].includes(prefs[key]) ? prefs[key] : 30)
    return field
  }
  const minutes = select('minutes')
  const limit = select('limit')
  const save = el('button', { className: 'primary' }, t('保存', 'Save'))
  save.onclick = async () => {
    save.disabled = true
    try {
      const r = await fetch('/kv', {
        method: 'PUT',
        body: JSON.stringify({ minutes: Number(minutes.value), limit: Number(limit.value) }),
      })
      if (!r.ok) throw Error()
      notice.textContent = t('已保存，下次开始时生效。', 'Saved for the next review.')
    } catch (e) {
      showError(e)
    } finally {
      save.disabled = false
    }
  }
  main.append(
    el(
      'section',
      {},
      el('h2', {}, t('每次守望的上限', 'Per-review limits')),
      el('label', {}, t('时长（分钟）', 'Minutes'), minutes),
      el('label', {}, t('辅助模型调用次数', 'Model requests'), limit),
      el(
        'p',
        { className: 'muted' },
        t(
          '先到任一上限即停止。每分钟最多插话一次，每次守望最多六次。可在插件的「模型与任务」中选复核模型。',
          'Stops at either limit. At most one interjection per minute and six per review. Choose a reviewer under Models & Tasks.',
        ),
      ),
      save,
    ),
  )
})
