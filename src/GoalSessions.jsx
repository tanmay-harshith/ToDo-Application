import React,{useState} from 'react'
function localDay(date=new Date()){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')}
export default function GoalSessions({task,user,refresh,allowed}){
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const sessions=(task.checkins||[]).filter(s=>s.userId===user.id)
 const today=sessions.find(s=>s.day===localDay())
 const days=new Set(sessions.map(s=>s.day))
 let streak=0
 const cursor=new Date()
 if(!days.has(localDay(cursor)))cursor.setDate(cursor.getDate()-1)
 while(days.has(localDay(cursor))){streak++;cursor.setDate(cursor.getDate()-1)}
 async function save(event){
  event.preventDefault();setBusy(true);setMessage('')
  const fields=new FormData(event.currentTarget)
  try{
   const response=await fetch('/api/tasks/'+task.id+'/checkins',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({day:localDay(),minutes:Number(fields.get('minutes')),note:fields.get('note')})})
   const result=await response.json();if(!response.ok)throw Error(result.error)
   await refresh();window.dispatchEvent(new Event('taskfolio-update'));setMessage('Today’s preparation saved.')
  }catch(error){setMessage(error.message)}finally{setBusy(false)}
 }
 return <section className="goal-sessions"><h4>Daily preparation</h4>
 <p>{sessions.length} practice days · {streak} day streak · {sessions.reduce((sum,s)=>sum+s.minutes,0)} minutes invested</p>
 <p>{today?'You showed up today. Your next session is tomorrow.':'One small session today moves your goal forward.'}</p>
 {allowed&&!task.completed&&<form className="tf-form" key={task.id} onSubmit={save}>
 <label>Minutes practiced today<input name="minutes" type="number" min="1" max="1440" required defaultValue={today?.minutes||25}/></label>
 <label>What did you work on?<textarea name="note" maxLength="2000" defaultValue={today?.note||''} placeholder="Topics covered, practice completed, or your next step"/></label>
 <button className="tf-dash-primary" disabled={busy}>{busy?'Saving…':today?'Update today’s session':'Log today’s session'}</button>
 </form>}
 <p role="status">{message}</p>
 {sessions.slice(0,14).map(s=><article key={s.day}><strong>{s.day} · {s.minutes} minutes</strong><p>{s.note||'Practice session completed.'}</p></article>)}
 </section>
}
