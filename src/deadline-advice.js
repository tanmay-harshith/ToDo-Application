import model from '../server/delay-model.json'
const groups=new Map(model.groups.map(g=>[g.key.join('|'),g]))
const find=key=>groups.get(key.join('|'))
const bin=days=>days<=3?'0-3':days<=7?'4-7':days<=14?'8-14':days<=30?'15-30':'31+'
const localDate=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
export function deadlineAdvice(task){
 const category=task.category||'Other',priority=task.priority||'Medium',repeat=task.ongoing?'Yes':'No'
 const group=[['full',category,priority,repeat],['category_priority',category,priority],['category',category]].map(find).find(g=>g&&g.total>=25)
 if(!group)return null
 const days=group.durationP80
 const suggested=new Date();suggested.setDate(suggested.getDate()+days)
 const date=localDate(suggested)
 return {date,days,samples:group.total}
}
