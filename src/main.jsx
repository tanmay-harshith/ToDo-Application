import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Dashboard from './Dashboard'
import './auth.css'
import './theme.css'
import './cinematic.css'

async function api(path, payload) {
  const response = await fetch(
    '/api/' + path,
    payload === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
  )
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The workspace service is unavailable. Please try again.')
  }
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Please try again.')
  return result
}

function Brand() {
  return (
    <div className="tf-brand">
      <span className="tf-brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      Taskfolio
    </div>
  )
}

function Reactor({large=false}){return <div className={'reactor '+(large?'reactor-large':'')} aria-hidden="true"><i/><b/><span/></div>}
function Experience({phase,done}){
 useEffect(()=>{if(!phase)return;const timer=setTimeout(done,phase==='startup'?2600:2200);return()=>clearTimeout(timer)},[phase,done])
 if(!phase)return null
 return <div className={'experience '+phase} role="status" aria-live="polite">
  <div className="hud-rings"/><div className="hud-scan"/>
  {phase==='startup'?<><Reactor large/><div className="experience-copy"><span>INITIALIZING SYSTEM...</span><span>ARC REACTOR ONLINE</span><strong>WELCOME, USER</strong></div></>:
   <><div className="access-symbol"><span>✓</span></div><div className="access-sweep"/><div className="experience-copy"><span>AUTHENTICATION SUCCESSFUL</span><span>WORKSPACE READY</span><strong>ACCESS GRANTED</strong></div></>}
  <button className="skip-experience" onClick={done}>Skip animation</button>
 </div>
}
function Illustration(){return <aside className="tf-poster" aria-label="Futuristic laboratory interface"><div className="hero-grid"/><div className="hero-orbit"/><div className="lab-reactor"><Reactor large/></div><div className="hero-copy"><span className="hero-tag">TASKFOLIO SYSTEMS</span><h2>Prepare for your<br/>next mission.</h2><p>Plan your work. Track your progress. Make every day count.</p></div></aside>}

function AuthForm({ onRefresh, onAuthenticated, invited, initialError }) {
  const [mode, setMode] = useState('login')
  const [error, setError] = useState(initialError || ({existing:'This email already has a workspace. Use your original sign-in method.',retry:'Provider sign-in was canceled or expired. Please try again.'}[new URL(location.href).searchParams.get('signin')]) || '')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const register = mode === 'register'
  const authenticate = useCallback(
    async (action, data) => {
      setBusy(true)
      setError('')
      try {
        await api('auth/' + action, data)
        await onRefresh()
        onAuthenticated()
      } catch (problem) {
        setError(problem.message)
      } finally {
        setBusy(false)
      }
    },
    [onRefresh],
  )
  function submit(event) {
    event.preventDefault()
    if (!busy)
      authenticate(mode, Object.fromEntries(new FormData(event.currentTarget)))
  }
  return (
    <div className="tf-auth">
      <main className="tf-signin">
        <Brand />
        <div className="tf-form-wrap">
          <h1>{register ? 'Create an account' : 'Welcome back'}</h1>
          <p>
            {invited
              ? 'Use the email address on your invitation to join the team.'
              : register
                ? 'Create your workspace for personal and team tasks.'
                : 'Sign in to your task workspace.'}
          </p>
          <form key={mode} onSubmit={submit}>
            {register && (
              <label>
                Your name
                <input
                  autoComplete="name"
                  name="name"
                  placeholder="Alex Morgan"
                  maxLength={80}
                  required
                />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                autoComplete="username"
                name="email"
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              Password
              <span className="tf-password">
                <input
                  type={visible ? 'text' : 'password'}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  name="password"
                  minLength={register ? 10 : undefined}
                  maxLength={register ? 256 : undefined}
                  required
                  placeholder={
                    register ? 'At least 10 characters' : 'Enter your password'
                  }
                />
                <button
                  type="button"
                  onClick={() => setVisible(!visible)}
                  aria-pressed={visible}
                  aria-label={visible ? 'Hide password' : 'Show password'}
                >
                  {visible ? 'Hide' : 'Show'}
                </button>
              </span>
            </label>
            {error && (
              <div className="tf-error" role="alert">
                {error}
              </div>
            )}
            <button className="tf-primary" disabled={busy}>
              {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <div className="tf-switch">
            {register ? 'Already have an account?' : 'New to Taskfolio?'}{' '}
            <button
              type="button"
              className="tf-link"
              disabled={busy}
              onClick={() => {
                setError('')
                setVisible(false)
                setMode(register ? 'login' : 'register')
              }}
            >
              {register ? 'Sign in' : 'Create an account'}
            </button>
          </div>
        </div>
      </main>
      <Illustration />
    </div>
  )
}

function App() {
  const [state, setState] = useState(null)
  const [phase,setPhase]=useState('startup')
  const finishPhase=useCallback(()=>setPhase(''),[])
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState(() =>
    new URL(location.href).searchParams.get('invite') || sessionStorage.getItem('taskfolio-return-invite'),
  )
  const refresh = useCallback(async () => {
    setState(await api('state'))
    setProblem('')
  }, [])
  useEffect(() => {
    refresh().catch((e) => setProblem(e.message))
  }, [refresh])
  function clearInvite() {
    const url = new URL(location.href)
    sessionStorage.removeItem('taskfolio-return-invite')
    url.searchParams.delete('invite')
    history.replaceState({}, '', url)
    setInvite(null)
    setProblem('')
  }
  async function logout() {
    try {
      await api('auth/logout', {})
      await refresh()
    } catch (error) {
      setProblem(error.message)
    }
  }
  async function join() {
    setBusy(true)
    try {
      await api('invites/accept', { token: invite })
      await refresh()
      clearInvite()
    } catch (error) {
      setProblem(error.message)
    } finally {
      setBusy(false)
    }
  }
  if (phase) return <Experience phase={phase} done={finishPhase}/>
  if (!state || (state.user && invite))
    return (
      <main className="tf-gate">
        <section>
          <Brand />
          <h1>
            {!state
              ? problem
                ? 'Workspace unavailable'
                : 'Opening workspace…'
              : 'Join your team'}
          </h1>
          {state?.user && (
            <p>
              Accept this invitation as <strong>{state.user.email}</strong> to
              access the team’s shared tasks.
            </p>
          )}
          {problem && (
            <div className="tf-error" role="alert">
              {problem}
            </div>
          )}
          {!state && problem && (
            <button
              className="tf-primary"
              onClick={() =>
                refresh().catch((error) => setProblem(error.message))
              }
            >
              Try again
            </button>
          )}
          {state?.user && (
            <>
              <button className="tf-primary" disabled={busy} onClick={join}>
                {busy ? 'Joining…' : 'Accept invitation'}
              </button>
              <div className="tf-gate-links">
                <button disabled={busy} className="tf-link" onClick={logout}>
                  Switch account
                </button>
                <button
                  disabled={busy}
                  className="tf-link"
                  onClick={clearInvite}
                >
                  Skip invitation
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    )
  if (!state.user)
    return (
      <> <AuthForm
        onRefresh={refresh}
        onAuthenticated={() => setPhase('access')}
        invited={Boolean(invite)}
        initialError={problem}
      /></>
    )
  return (
    <>
      {problem && (
        <div className="tf-error" role="alert">
          {problem}
        </div>
      )}
      <Dashboard user={state.user} onLogout={logout} />
    </>
  )
}

createRoot(document.getElementById('root')).render(<App />)
