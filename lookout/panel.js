const bus = new BroadcastChannel('lookout.v1')
function request(action, args = {}) {
  const reqId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const send = () => bus.postMessage({ reqId, action, args })
    const retry = setInterval(send, 800)
    const timeout = setTimeout(() => finish({ error: 'TIMEOUT' }), 15000)
    function receive({ data }) {
      if (data.reqId === reqId) finish(data)
    }
    function finish(data) {
      clearTimeout(timeout)
      clearInterval(retry)
      bus.removeEventListener('message', receive)
      if (data.error) reject({ code: data.error })
      else resolve(data.result)
    }
    bus.addEventListener('message', receive)
    send()
  })
}
run(async () => {
  const labels = {
    log: t('仅记录', 'Logged'),
    limited: t('已限频', 'Rate limited'),
    steer: t('已插话', 'Interjected'),
    queue: t('已排队', 'Queued'),
    pending: t('投递中', 'Sending'),
    unknown: t('投递未知，已停止，请核对原任务', 'Delivery unknown. Check the task.'),
    rejected: t('投递被拒，已停止', 'Delivery rejected. Stopped.'),
    expired: t('时间已到', 'Time limit reached'),
    limit: t('已达调用上限', 'Request limit reached'),
    stopped: t('已停止', 'Stopped'),
    NO_CANDIDATE: t('请配置辅助模型', 'Configure a utility model'),
    PERMISSION_DENIED: t('权限不足', 'Permission denied'),
    BAD_MODEL_OUTPUT: t('复核格式异常', 'Invalid review'),
    review_failed: t('复核失败', 'Review failed'),
  }
  const status = el('section')
  const timeline = el('section')
  const task = el('select', { required: true })
  const focus = el('textarea', {
    rows: 3,
    required: true,
    maxLength: 500,
    placeholder: t(
      '例如：批量选择只能作用于可见项，留意折叠分组。',
      'Example: Select all must exclude collapsed groups.',
    ),
  })
  const speak = el('input', { type: 'checkbox' })
  const reload = el('button', { type: 'button' }, t('刷新', 'Refresh'))
  const start = el('button', { className: 'primary' }, t('开始守望', 'Start review'))
  const form = el(
    'form',
    {},
    el('label', {}, t('本机任务', 'Local task'), el('div', { className: 'row' }, task, reload)),
    el('label', {}, t('目标和约束', 'Goal and constraints'), focus),
    el('label', { className: 'row' }, speak, t('允许在原任务主动插话', 'Allow interjections in this task')),
    el(
      'small',
      {},
      t(
        '宿主全局投递工具事件。仅选中任务的工具片段和关注点会交给辅助模型，可能计费。请避开敏感任务。插话不可用时会排队，可能启动下一轮。',
        'Tool events arrive globally. Only the selected task’s excerpts and focus go to the utility model. Costs may apply. Avoid sensitive tasks. Queued advice may start another turn.',
      ),
    ),
    start,
  )
  async function tasks() {
    reload.disabled = true
    try {
      const list = await request('list')
      task.replaceChildren(new Option(t('选择一项任务', 'Select a task'), ''))
      for (const item of list)
        task.add(new Option((item.label || item.id) + ' · ' + item.id.slice(-6), item.id))
      if (!list.length) notice.textContent = t('请先创建本机普通任务。', 'Create a local task first.')
    } catch (e) {
      showError(e)
    } finally {
      reload.disabled = false
    }
  }
  reload.onclick = tasks
  async function act(button, action, args) {
    button.disabled = true
    notice.textContent = ''
    try {
      render(await request(action, args))
    } catch (e) {
      showError(e)
    } finally {
      button.disabled = false
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    act(start, 'start', { id: task.value, focus: focus.value, speak: speak.checked })
  }
  let active = false
  function render(s) {
    status.replaceChildren()
    timeline.replaceChildren()
    form.hidden = s.active
    if (active && !s.active) {
      speak.checked = false
      focus.value = ''
      tasks()
    }
    active = s.active
    const state = s.active ? t('守望中', 'Watching') : labels[s.reason] || t('未开启', 'Idle')
    const row = el(
      'div',
      { className: 'row' },
      el('h2', {}, s.label || t('选择任务开始复核', 'Choose a task to review')),
      el('strong', {}, state),
    )
    status.append(row)
    if (s.label) {
      status.append(
        el(
          'p',
          {},
          t('事件 ', 'Events ') +
            s.events +
            '   ·   ' +
            t('复核 ', 'Reviews ') +
            s.calls +
            '/' +
            s.limit +
            '   ·   ' +
            t('去重 ', 'Duplicates ') +
            s.suppressed,
        ),
        el(
          'small',
          {},
          [
            s.speak ? t('主动插话', 'Interject') : labels.log,
            s.model,
            s.active ? t('截止 ', 'Until ') + new Date(s.deadline).toLocaleTimeString() : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      )
      if (s.gaps)
        status.append(
          el(
            'small',
            {},
            t('部分事件丢失或截断，记录可能不完整。', 'Some events were dropped or truncated.'),
          ),
        )
      const button = el('button', {}, s.active ? t('停止守望', 'Stop') : t('清空记录', 'Clear timeline'))
      button.onclick = () => act(button, s.active ? 'stop' : 'clear')
      status.append(button)
    }
    timeline.append(el('h2', {}, t('纠偏时间线', 'Timeline')))
    if (!s.timeline.length) timeline.append(el('small', {}, t('还没有预警或纠偏。', 'No findings yet.')))
    for (const item of s.timeline) {
      const kind = item.kind === 'warning' ? t('提前预警', 'Warning') : t('主动纠偏', 'Correction')
      timeline.append(
        el(
          'article',
          {},
          el('strong', {}, kind + ' · ' + labels[item.delivery]),
          el('p', {}, item.detail),
          el('small', {}, new Date(item.at).toLocaleTimeString()),
        ),
      )
    }
  }
  main.append(status, form, timeline)
  form.hidden = true
  bus.onmessage = ({ data }) => {
    if (data.state) render(data.state)
  }
  await fetch('/wake')
  const state = await request('status')
  render(state)
  if (!state.active) await tasks()
})
