import React,{useState} from 'react'
import './calendar-view.css'
const key=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
export default function TaskCalendar({tasks,onOpen}){
 const [month,setMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1))
 const first=new Date(month.getFullYear(),month.getMonth(),1)
 const start=new Date(first);start.setDate(1-first.getDay())
 const cells=Array.from({length:42},(_,i)=>{const day=new Date(start);day.setDate(start.getDate()+i);return day})
 function move(n){setMonth(new Date(month.getFullYear(),month.getMonth()+n,1))}
 return <div className="task-calendar">
 <header><h3>{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h3><div><button onClick={()=>setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1))}>Today</button><button aria-label="Previous month" onClick={()=>move(-1)}>‹</button><button aria-label="Next month" onClick={()=>move(1)}>›</button></div></header>
 <div className="calendar-grid">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><strong className="weekday" key={day}>{day}</strong>)}
 {cells.map(day=>{const date=key(day);return <div key={date} className={'calendar-day '+(day.getMonth()!==month.getMonth()?'outside ':'')+(date===key(new Date())?'today':'')}><time dateTime={date}>{day.getDate()}</time><div className="calendar-events">{tasks.filter(task=>task.dueDate===date).map(task=><button key={task.id} className={task.completed?'completed':''} onClick={()=>onOpen(task.id)} title={task.title}>{task.dueTime ? task.dueTime+" · " : ""}{task.title}</button>)}</div></div>})}</div>
 <p>Tasks appear on their saved deadline. Ongoing goals without a target date stay in the task list.</p>
 </div>
}
