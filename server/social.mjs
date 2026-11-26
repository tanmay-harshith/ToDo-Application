import { randomBytes, createHash } from 'node:crypto'

export function providers() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) return []
  return (process.env.SOCIAL_PROVIDERS || '').split(',').map(s => s.trim()).filter(s => ['apple','azure'].includes(s))
}

export function beginSocial(provider, res) {
  const verifier = randomBytes(48).toString('base64url')
  const origin = new URL(process.env.APP_ORIGIN || 'http://localhost:5173').origin
  const url = new URL('/auth/v1/authorize', process.env.SUPABASE_URL)
  url.searchParams.set('provider',provider)
  url.searchParams.set('redirect_to',origin + '/api/social/callback')
  url.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'))
  url.searchParams.set('code_challenge_method','s256')
  if (provider === 'azure') url.searchParams.set('scopes','email')
  res.setHeader('Set-Cookie','tf_flow='+verifier+'; HttpOnly; SameSite=Lax; Path=/api/social/callback; Max-Age=600'+(origin.startsWith('https:')?'; Secure':''))
  res.writeHead(303,{Location:url.href,'Cache-Control':'no-store'})
  res.end()
}

export async function finishSocial(req) {
  const verifier = /(?:^|;\s*)tf_flow=([\w-]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
  const code = new URL(req.url,'http://localhost').searchParams.get('code')
  if (!verifier || !code || !providers().length) throw Error('Incomplete sign-in.')
  const issuer = new URL(process.env.SUPABASE_URL).origin
  const result = await fetch(issuer+'/auth/v1/token?grant_type=pkce',{
    method:'POST',headers:{'Content-Type':'application/json',apikey:process.env.SUPABASE_PUBLISHABLE_KEY},
    body:JSON.stringify({auth_code:code,code_verifier:verifier}),signal:AbortSignal.timeout(10000)
  })
  if (!result.ok) throw Error('Sign-in expired.')
  const {user} = await result.json()
  if (!user?.id || !user.email_confirmed_at || !providers().includes(user.app_metadata?.provider) && !user.identities?.some(i=>providers().includes(i.provider))) throw Error('Unconfirmed identity.')
  return {subject:issuer+'|'+user.id,email:user.email,name:user.user_metadata?.full_name || user.email}
}
