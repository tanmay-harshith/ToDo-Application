import {deadlineAdvice} from './deadline-advice.js'
import TaskProgress from './TaskProgress.jsx'
import {taskStreak} from './task-metrics.js'
import TaskCalendar from './TaskCalendar.jsx'
import GoalSessions from './GoalSessions.jsx'
import Intelligence from './Intelligence.jsx'
import {calendarUrl} from './calendar.js'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import './dashboard.css'

const paths = {
  check: 'm5 12 4 4L19 6',
  box: 'M4 6h16v14H4z M8 6V4h8v2',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  team: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 5a4 4 0 0 1 0 8 M18 15a4 4 0 0 1 3 4v2 M13 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  plus: 'M12 5v14 M5 12h14',
  logout: 'M10 4H4v16h6 M9 12h11 M16 8l4 4-4 4',
  calendar: 'M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18',
  flag: 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  done: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 12l3 3 5-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 6v6l4 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1',
  board: 'M3 4h7v16H3z M14 4h7v10h-7z',
  close: 'm6 6 12 12 M18 6 6 18',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  folder: 'M3 7V5h7l3 3h8v12H3z',
  note: 'M3 4h18v13H9l-6 4z',
  edit: 'm4 16 12-12 4 4L8 20H4z',
  trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15',
  link: 'm9 15 6-6 M8 12l-2 2a3 3 0 0 0 4 4l3-3 M16 12l2-2a3 3 0 0 0-4-4l-3 3',
  panel: 'M3 5h18v14H3z M9 5v14',
}
function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
const labels = ['All tasks', 'Pending', 'Overdue', 'Completed']
const tint = ['blue', 'amber', 'red', 'green']
function today() {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function status(t) {
  return t.completed
    ? 'Completed'
    : t.dueDate && (t.dueDate < today() || (t.dueDate === today() && t.dueTime && t.dueTime < new Date().toTimeString().slice(0,5)))
      ? 'Overdue'
      : 'Pending'
}
function formatDate(value) {
  return value
    ? new Date(value + 'T12:00:00').toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'No deadline'
}
function initials(value) {
  return (value || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase()
}
async function api(path, method = 'GET', body) {
  const r = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error || 'The request failed. Please try again.')
  return data
}
function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="tf-modal"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="tf-icon" aria-label="Close dialog" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  )
}
function TaskForm({ task, team, user, save, close, busy, replan = false }) {
  const [draft, set] = useState(() => ({
    ...{
      ongoing: false,
      title: '',
      description: '',
      dueDate: '',
      dueTime: '',
      progress: 0,
      category: 'Personal',
      effort: 'Medium',
      priority: 'Medium',
      project: '',
      assigneeId: user.id,
      subtasks: [],
    },
    ...task,
    ...(replan ? {
      dueDate: '',
      dueTime: '',
      progress: 0,
      completed: false,
      subtasks: (task?.subtasks || []).map(s => ({...s, done: false})),
    } : {}),
  }))
  const field = (key, val) => set((d) => ({ ...d, [key]: val }))
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save({
          ...draft,
          subtasks: draft.subtasks.filter((s) => s.title.trim()),
        })
      }}
      className="tf-form"
    >
      <label>Type<select value={draft.ongoing ? 'goal' : 'task'} onChange={e=>field('ongoing',e.target.value==='goal')}>
        <option value="task">Task</option><option value="goal">Ongoing goal · daily preparation</option>
      </select></label>
      {draft.ongoing && <p className="goal-hint">Keep preparing every day. Leave the deadline empty if your finish date is unknown. Log each session from the goal details.</p>}
      <label>
        Task name
        <input
          autoFocus
          required
          maxLength="200"
          value={draft.title}
          onChange={(e) => field('title', e.target.value)}
          placeholder="What needs to get done?"
        />
      </label>
      <label>
        Description
        <textarea
          value={draft.description}
          onChange={(e) => field('description', e.target.value)}
          rows="3"
          placeholder="Add details"
        />
      </label>
      <div className="tf-form-row">
        <label>Category<select value={draft.category || 'Other'} onChange={e=>field('category',e.target.value)}>{['Personal','Work','Family','Shopping','Health','Fitness','Studies','Finance','Home','Travel','Social','Errands','Software Engineering','Data Engineering & AI','DevOps & Infrastructure','Finance & Compliance','Marketing & Content','Operations','Product Design','Quality Assurance','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Effort<select value={draft.effort || 'Medium'} onChange={e=>field('effort',e.target.value)}>{['Light','Medium','Hard'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Priority<select value={draft.priority || 'Medium'} onChange={e=>field('priority',e.target.value)}>{['Low','Medium','High','Urgent'].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
      {deadlineAdvice(draft) && <div className="goal-hint" role="status">Historical suggestion: {deadlineAdvice(draft).days} days from today ({deadlineAdvice(draft).date}), based on {deadlineAdvice(draft).samples} similar tasks. The suggested date is a historical 80th percentile, not a guarantee. <button type="button" className="tf-secondary" onClick={()=>field('dueDate',deadlineAdvice(draft).date)}>Use suggested date</button></div>}
      <div className="tf-form-row">
        <label>
          {draft.ongoing ? "Target date (optional)" : "Deadline"}
          <input
            type="date"
            value={draft.dueDate || ''}
            onChange={(e) => field('dueDate', e.target.value)}
          />
        </label>
        <label>Deadline time<input type="time" value={draft.dueTime || ''} disabled={!draft.dueDate} onChange={e=>field('dueTime',e.target.value)}/></label>
        <label>
          Project
          <input
            value={draft.project || ''}
            onChange={(e) => field('project', e.target.value)}
            placeholder="Project name"
          />
        </label>
      </div>
      {team && (
        <label>
          Assigned to
          <select
            value={draft.assigneeId || user.id}
            onChange={(e) => field('assigneeId', e.target.value)}
          >
            {team.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.email}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="tf-subedit">
        <b>Subtasks</b>
        {draft.subtasks.map((s, i) => (
          <div key={i}>
            <input
              aria-label={'Subtask ' + (i + 1)}
              placeholder="Subtask name"
              value={s.title}
              onChange={(e) =>
                field(
                  'subtasks',
                  draft.subtasks.map((x, j) =>
                    i === j ? { ...x, title: e.target.value } : x,
                  ),
                )
              }
            />
            <button
              type="button"
              className="tf-icon"
              aria-label="Remove subtask"
              onClick={() =>
                field(
                  'subtasks',
                  draft.subtasks.filter((_, j) => j !== i),
                )
              }
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="tf-text"
          onClick={() =>
            field('subtasks', [...draft.subtasks, { title: '', done: false }])
          }
        >
          <Icon name="plus" />
          Add subtask
        </button>
      </div>
      <footer>
        <button type="button" className="tf-secondary" onClick={close}>
          Cancel
        </button>
        <button
          className="tf-dash-primary"
          disabled={busy || !draft.title.trim()}
        >
          {replan ? 'Create new plan' : task ? 'Save changes' : 'Create task'}
        </button>
      </footer>
    </form>
  )
}
export default function Dashboard({ user, onLogout }) {
  const [data, setData] = useState({ teams: [], tasks: [] }),
    [scope, setScope] = useState(null),
    [filter, setFilter] = useState('All tasks'),
    [query, setQuery] = useState(''),
    [project, setProject] = useState(''),
    [view, setView] = useState('list'),
    [mobile, setMobile] = useState(false),
    [modal, setModal] = useState(''),
    [selected, setSelected] = useState(null),
    [input, setInput] = useState(''),
    [invite, setInvite] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(false)
  const refresh = useCallback(async () => {
    const next = await api('state')
    setData(next)
    setLoaded(true)
  }, [])
  useEffect(() => {
    const update = () => refresh().catch((e) => setError(e.message))
    update()
    window.addEventListener('focus', update)
    const id = setInterval(update, 30000)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', update)
    }
  }, [refresh])
  const team = data.teams.find((t) => t.id === scope),
    all = data.tasks.filter((t) => (scope ? t.teamId === scope : !t.teamId)),
    projects = [...new Set(all.map((t) => t.project).filter(Boolean))].sort()
  const tasks = all
    .filter(
      (t) =>
        (filter === 'All tasks' || status(t) === filter) &&
        (!project || t.project === project) &&
        (!query ||
          [t.title, t.project, t.description]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase())),
    )
    .sort(
      (a, b) =>
        Number(a.completed) - Number(b.completed) ||
        (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
        b.createdAt.localeCompare(a.createdAt),
    )
  const active = data.tasks.find((t) => t.id === selected),
    allowed = (t) => [t.ownerId, t.assigneeId, team?.hostId].includes(user.id)
  function navigate(id) {
    setScope(id)
    setFilter('All tasks')
    setProject('')
    setQuery('')
    setMobile(false)
  }
  function open(kind, id = null) {
    setModal(kind)
    setSelected(id)
    setInput('')
    setInvite('')
    setError('')
  }
  function close() {
    setModal('')
    setError('')
  }
  async function action(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function toggle(t) {
    action(() => api('tasks/' + t.id, 'PATCH', { completed: !t.completed }))
  }
  const counts = labels.map((l, i) =>
    i ? all.filter((t) => status(t) === l).length : all.length,
  )
  const title = team?.name || 'My tasks'
  function taskRow(t) {
    const streak=taskStreak(t)
    const stat = status(t)
    const member = team?.members.find((m) => m.id === t.assigneeId)
    return (
      <article className="tf-task" key={t.id}>
        <button
          aria-label={(t.ongoing ? 'Open goal ' : t.completed ? 'Reopen ' : 'Complete ') + t.title}
          disabled={!allowed(t) || busy}
          className={'tf-tick ' + (t.completed ? 'checked' : '')}
          onClick={() => t.ongoing ? open("detail",t.id) : toggle(t)}
        >
          {t.completed && <Icon name="check" size={14} />}
        </button>
        <button className="tf-task-main" onClick={() => open('detail', t.id)}>
          <strong>{t.title}</strong><span className="task-progress-label">{t.progress || 0}% complete · 🔥 {streak} day streak</span><span className="task-progress-track"><i style={{width:(t.progress||0)+'%'}}/></span>
          <span>
            {t.ongoing && <span>Daily preparation</span>}{t.category && <span>{t.category} · {t.effort || 'Medium'} effort</span>}{t.shiftCount > 0 && <span>↪ {t.shiftCount} deadline shift{t.shiftCount === 1 ? '' : 's'}</span>}
            {t.project && (
              <>
                <Icon name="folder" size={14} />
                {t.project}
              </>
            )}
            {!!t.subtasks.length && (
              <>
                <Icon name="list" size={14} />
                {t.subtasks.filter((s) => s.done).length}/{t.subtasks.length}
              </>
            )}
            {!!t.comments.length && (
              <>
                <Icon name="note" size={14} />
                {t.comments.length}
              </>
            )}
            {member && <>{member.name}</>}
          </span>
        </button>
        <span className={'tf-date ' + (stat === 'Overdue' ? 'late' : '')}>
          <Icon name="calendar" size={15} />
          {formatDate(t.dueDate)}{t.dueTime ? ' · '+t.dueTime : ''}
        </span>
        <span className={'tf-chip ' + tint[labels.indexOf(stat)]}>{stat}</span>
      </article>
    )
  }
  return (
    <div className="tf-app">
      {mobile && (
        <button
          aria-label="Close navigation"
          className="tf-scrim"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={'tf-side ' + (mobile ? 'open' : '')}>
        <div className="tf-dash-brand">
          <span className="tf-brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Taskfolio
        </div>
        <div className="tf-side-body">
          <div className="tf-navlabel">Workspace</div>
          <button
            className={'tf-nav ' + (!scope ? 'active' : '')}
            onClick={() => navigate(null)}
          >
            <Icon name="box" />
            My tasks
          </button>
          <div className="tf-navlabel teamlabel">
            Teams
            <button aria-label="Create a team" onClick={() => open('team')}>
              <Icon name="plus" size={17} />
            </button>
          </div>
          {data.teams.map((t) => (
            <button
              className={'tf-nav ' + (scope === t.id ? 'active' : '')}
              key={t.id}
              onClick={() => navigate(t.id)}
            >
              <Icon name="team" />
              {t.name}
            </button>
          ))}
          {!data.teams.length && (
            <button className="tf-nav addteam" onClick={() => open('team')}>
              <Icon name="team" />
              Create a team
            </button>
          )}
        </div>
        <div className="tf-account">
          <i>{initials(user.name)}</i>
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </div>
          <button aria-label="Sign out" title="Sign out" onClick={onLogout}>
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      <main className="tf-work">
        <header className="tf-top">
          <button
            className="tf-menu tf-icon"
            aria-label="Open navigation"
            onClick={() => setMobile(true)}
          >
            <Icon name="menu" />
          </button>
          <Icon name="panel" size={17} />
          <span>Workspace</span>
          <em>/</em>
          <b>{title}</b>
          <div className="tf-top-date">
            <Icon name="calendar" size={16} />
            {new Date().toLocaleDateString(undefined, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
          </div>
        </header>
        <div className="tf-page">
          <div className="tf-heading">
            <div>
              <div className="tf-eyebrow">
                <span />
                {team ? 'Team workspace' : 'Personal workspace'}
              </div>
              <h1>{title}</h1>
            </div>
            <div className="tf-actions">
              {team && (
                <button
                  className="tf-secondary"
                  onClick={() => open('members')}
                >
                  <Icon name="team" />
                  Members
                </button>
              )}
              <button
                className="tf-dash-primary"
                onClick={() => open('create')}
              >
                <Icon name="plus" />
                New task
              </button>
            </div>
          </div>
          <Intelligence key={user.id} user={user}/>
          <div className="tf-summary-line" aria-label="Task summary">
            <span><strong>{loaded ? counts[1] + counts[2] : '—'}</strong> tasks to go</span>
            <span className="tf-summary-complete"><strong>{counts[3]}</strong> completed</span>
            {counts[2] > 0 && <button onClick={() => setFilter('Overdue')}>{counts[2]} overdue</button>}
            <div className="tf-summary-progress" role="progressbar" aria-label="Tasks completed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={counts[0] ? Math.round(counts[3]/counts[0]*100) : 0}><i style={{width:(counts[0] ? counts[3]/counts[0]*100 : 0)+'%'}}/></div>
          </div>
          <div className="tf-toolbar">
            <h2>Your tasks</h2>
            <div className="tf-views">
              {['list', 'board', 'calendar'].map((v) => (
                <button
                  key={v}
                  aria-pressed={v === view}
                  aria-label={v + ' view'}
                  title={v + ' view'}
                  onClick={() => setView(v)}
                >
                  <Icon name={v === 'calendar' ? 'calendar' : v} size={16} />
                </button>
              ))}
            </div>
          </div>
          <section className="tf-listbox">
            <div className="tf-controls">
              <div className="tf-tabs">
                {labels.map((l) => (
                  <button
                    key={l}
                    aria-pressed={filter === l}
                    onClick={() => setFilter(l)}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <label className="tf-search">
                <Icon name="search" size={16} />
                <input
                  placeholder="Search tasks"
                  aria-label="Search tasks"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {projects.length > 0 && (
                <select
                  aria-label="Filter by project"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                >
                  <option value="">All projects</option>
                  {projects.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              )}
            </div>
            {view === 'calendar' && <TaskCalendar tasks={tasks} onOpen={id => open('detail',id)}/>}
            {error && !modal && (
              <p role="alert" className="tf-dash-error">
                {error}
              </p>
            )}
            {view === 'calendar' ? null : !loaded ? (
              <div className="tf-empty">Loading tasks…</div>
            ) : tasks.length ? (
              view === 'list' ? (
                <div>{tasks.map(taskRow)}</div>
              ) : (
                <div className="tf-board">
                  {labels
                    .slice(1)
                    .filter((l) => filter === 'All tasks' || filter === l)
                    .map((l) => (
                      <section key={l}>
                        <h3>
                          {l}{' '}
                          <small>
                            {tasks.filter((t) => status(t) === l).length}
                          </small>
                        </h3>
                        {tasks.filter((t) => status(t) === l).map(taskRow)}
                      </section>
                    ))}
                </div>
              )
            ) : (
              <div className="tf-empty">
                <div className="tf-dash-paper" aria-hidden="true">
                  <i />
                  <b />
                  <b />
                  <b />
                </div>
                <h3>
                  {all.length
                    ? 'No matching tasks'
                    : 'Your task list starts here'}
                </h3>
                <p>
                  {all.length
                    ? 'Try a different search or filter.'
                    : 'Add your first task to track its deadline and progress.'}
                </p>
                <button
                  className="tf-secondary"
                  onClick={() =>
                    all.length
                      ? (setFilter('All tasks'), setProject(''), setQuery(''))
                      : open('create')
                  }
                >
                  {all.length ? (
                    'Reset filters'
                  ) : (
                    <>
                      <Icon name="plus" size={16} />
                      Add a task
                    </>
                  )}
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
      {modal && (
        <Modal
          title={
            {
              create: 'New task',
              edit: 'Edit task',
              replan: 'Plan this task again',
              detail: 'Task details',
              team: 'Create a team',
              members: 'Team members',
              delete: 'Delete task',
            }[modal]
          }
          close={close}
        >
          {error && (
            <p className="tf-dash-error" role="alert">
              {error}
            </p>
          )}
          {(modal === 'create' || modal === 'edit' || modal === 'replan') && (
            <>
            {modal === 'replan' && <p className="goal-hint">A new task will be created. The previous task and its progress history stay available. Set a new deadline before saving if you need one.</p>}
            <TaskForm
              task={modal === 'edit' || modal === 'replan' ? active : null}
              replan={modal === 'replan'}
              team={team}
              user={user}
              close={close}
              busy={busy}
              save={(d) =>
                action(async () => {
                  const fields = {
                    title: d.title.trim(),
                    description: d.description,
                    dueDate: d.dueDate || '',
                    dueTime: d.dueTime || '',
                    ongoing: !!d.ongoing,
                    category: d.category || 'Other',
                    effort: d.effort || 'Medium',
                    priority: d.priority || 'Medium',
                    progress: d.progress || 0,
                    teamId: scope,
                    project: d.project,
                    assigneeId: d.assigneeId,
                    subtasks: d.subtasks,
                  }
                  await api(
                    modal === 'edit' ? 'tasks/' + active.id : 'tasks',
                    modal === 'edit' ? 'PATCH' : 'POST',
                    fields,
                  )
                  close()
                })
              }
            />
            </>
          )}
          {modal === 'team' && (
            <form
              className="tf-form"
              onSubmit={(e) => {
                e.preventDefault()
                action(async () => {
                  const r = await api('teams', 'POST', { name: input.trim() })
                  navigate(r.id)
                  close()
                })
              }}
            >
              <label>
                Team name
                <input
                  autoFocus
                  required
                  maxLength="100"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </label>
              <footer>
                <button
                  disabled={busy || !input.trim()}
                  className="tf-dash-primary"
                >
                  Create team
                </button>
              </footer>
            </form>
          )}
          {modal === 'members' && team && (
            <div className="tf-detail">
              {team.members.map((m) => (
                <div className="tf-member" key={m.id}>
                  <i>{initials(m.name)}</i>
                  <div>
                    <strong>{m.name}</strong>
                    <small>{m.email}</small>
                  </div>
                  {m.id === team.hostId && (
                    <span className="tf-chip blue">Host</span>
                  )}
                </div>
              ))}
              {user.id === team.hostId && (
                <form
                  className="tf-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    action(async () => {
                      const r = await api(
                        'teams/' + team.id + '/invites',
                        'POST',
                        { email: input.trim() },
                      )
                      setInvite(
                        location.origin +
                          '/?invite=' +
                          encodeURIComponent(r.token),
                      )
                    })
                  }}
                >
                  <label>
                    Invite by email
                    <input
                      required
                      type="email"
                      placeholder="teammate@example.com"
                      value={input}
                      onChange={(e) => {
                        setInput(e.target.value)
                        setInvite('')
                      }}
                    />
                  </label>
                  <button disabled={busy} className="tf-secondary">
                    <Icon name="link" />
                    Create invitation link
                  </button>
                  {invite && (
                    <label>
                      Share this link with {input}
                      <input
                        readOnly
                        value={invite}
                        onFocus={(e) => e.target.select()}
                      />
                    </label>
                  )}
                </form>
              )}
            </div>
          )}
          {modal === 'delete' && active && (
            <div className="tf-detail">
              <p>Delete “{active.title}” and its progress history?</p>
              <footer>
                <button
                  className="tf-secondary"
                  onClick={() => open('detail', active.id)}
                >
                  Cancel
                </button>
                <button
                  disabled={busy}
                  className="tf-danger"
                  onClick={() =>
                    action(async () => {
                      await api('tasks/' + active.id, 'DELETE')
                      close()
                    })
                  }
                >
                  Delete task
                </button>
              </footer>
            </div>
          )}
          {modal === 'detail' && active && (
            <div className="tf-detail">
              <span
                className={'tf-chip ' + tint[labels.indexOf(status(active))]}
              >
                {status(active)}
              </span>
              <h3>{active.title}</h3><p>{active.category || 'Other'} · {active.effort || 'Medium'} effort · {active.priority || 'Medium'} priority{active.shiftCount ? ` · deadline shifted ${active.shiftCount} time(s)` : ''}</p>
              <TaskProgress task={active} refresh={refresh} allowed={allowed(active)}/>
              {active.ongoing && <GoalSessions task={active} user={user} refresh={refresh} allowed={allowed(active)}/>}
              <p className="tf-description">
                {active.description || 'No description added.'}
              </p>
              <div className="tf-meta">
                <span>
                  <Icon name="calendar" />
                  {active.ongoing && !active.dueDate ? 'Ongoing · no deadline' : formatDate(active.dueDate)}{active.dueTime ? ' · '+active.dueTime : ''}
                </span>
                {active.project && (
                  <span>
                    <Icon name="folder" />
                    {active.project}
                  </span>
                )}
                {team && (
                  <span>
                    <Icon name="team" />
                    {team.members.find((m) => m.id === active.assigneeId)
                      ?.name || 'Unassigned'}
                  </span>
                )}
              </div>
              {active.dueDate && <p><a className="tf-secondary" href={calendarUrl(active)} target="_blank" rel="noreferrer"><Icon name="calendar"/> Add to Google Calendar</a></p>}
              {allowed(active) && (
                <div className="tf-detail-actions">
                  <button
                    disabled={busy}
                    className="tf-secondary"
                    onClick={() => toggle(active)}
                  >
                    <Icon name="check" />
                    {active.completed ? 'Reopen' : active.ongoing ? 'Finish goal' : 'Mark complete'}
                  </button>
                  <button
                    className="tf-secondary"
                    onClick={() => open('edit', active.id)}
                  >
                    <Icon name="edit" />
                    Edit
                  </button>
                  <button className="tf-secondary" onClick={() => open('replan', active.id)}>
                    Plan this task again
                  </button>
                  <button
                    aria-label="Delete task"
                    className="tf-icon"
                    onClick={() => open('delete', active.id)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )}
              {!!active.subtasks.length && (
                <section>
                  <h4>
                    Subtasks{' '}
                    <small>
                      {active.subtasks.filter((s) => s.done).length}/
                      {active.subtasks.length}
                    </small>
                  </h4>
                  {active.subtasks.map((s, i) => (
                    <label className="tf-subrow" key={s.id || i}>
                      <input
                        type="checkbox"
                        disabled={!allowed(active) || busy}
                        checked={s.done}
                        onChange={() =>
                          action(() =>
                            api('tasks/' + active.id, 'PATCH', {
                              subtasks: active.subtasks.map((x, j) =>
                                i === j ? { ...x, done: !x.done } : x,
                              ),
                            }),
                          )
                        }
                      />
                      {s.title}
                    </label>
                  ))}
                </section>
              )}
              <section>
                <h4>
                  Progress comments <small>{active.comments.length}</small>
                </h4>
                {active.comments.map((c) => (
                  <div className="tf-comment" key={c.id}>
                    <strong>{c.authorName}</strong>
                    <time>{new Date(c.createdAt).toLocaleString()}</time>
                    <p>{c.text}</p>
                  </div>
                ))}
                <form
                  className="tf-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    action(async () => {
                      await api('tasks/' + active.id + '/comments', 'POST', {
                        text: input.trim(),
                      })
                      setInput('')
                    })
                  }}
                >
                  <textarea
                    aria-label="Progress comment"
                    placeholder="Share a progress update…"
                    value={input}
                    rows="2"
                    onChange={(e) => setInput(e.target.value)}
                  />
                  <button
                    disabled={busy || !input.trim()}
                    className="tf-dash-primary"
                  >
                    Post comment
                  </button>
                </form>
              </section>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
