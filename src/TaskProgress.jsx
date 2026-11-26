import React,{useEffect,useState} from 'react'
import {taskStreak} from './task-metrics.js'
export default function TaskProgress({task,refresh,allowed}){
 const [value,setValue]=useState(task.progress||0),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>setValue(task.progress||0),[task.id,task.progress])
 async function save(){setBusy(true);setMessage('');try{const response=await fetch('/api/tasks/'+task.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({progress:Number(value)})});if(!response.ok)throw Error((await response.json()).error);const comment=await fetch('/api/tasks/'+task.id+'/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Progress update: '+value+'% completed.'})});if(!comment.ok)throw Error((await comment.json()).error);await refresh();window.dispatchEvent(new Event('taskfolio-update'));setMessage('Progress saved')}catch(error){setMessage(error.message)}finally{setBusy(false)}}
 return <section className="task-progress-detail"><h4>Progress · {value}% <span>🔥 {taskStreak(task)} day streak</span></h4><div className="task-progress-track"><i style={{width:value+'%'}}/></div>{allowed&&!task.completed&&<div className="task-progress-input"><input aria-label="Task progress" type="range" min="0" max="100" step="5" value={value} onChange={event=>setValue(event.target.value)}/><button className="tf-secondary" disabled={busy} onClick={save}>Save update</button></div>}<p role="status">{message}</p></section>
}
