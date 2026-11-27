import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { runContract } from './contract.mjs'
const directory=await mkdtemp(join(tmpdir(),'taskfolio-vercel-'))
process.env.TURSO_DATABASE_URL='file:'+join(directory,'cloud-test.sqlite')
process.env.VERCEL='1'
try {
 const {default:handler}=await import('../api/handler.js')
 await runContract(async request=>{
  const original=new URL(request.url)
  const route=original.pathname.replace(/^\/api\//,'')
  const content=await request.text()
  const req=Readable.from([])
  Object.assign(req,{
   method:request.method,
   url:'/api/handler?route='+encodeURIComponent(route),
   query:{route},
   body:content?JSON.parse(content):{},
   socket:{remoteAddress:'vercel-contract'},
   headers:Object.fromEntries(request.headers),
  })
  const headers=new Headers()
  let status=200,body=''
  await handler(req,{
   headersSent:false,
   setHeader(key,value){headers.set(key,value)},
   getHeader(key){return headers.get(key)},
   writeHead(code,values){status=code;for(const [key,value] of Object.entries(values||{}))headers.set(key,value)},
   end(value){body=value||''},
  })
  return new Response(body,{status,headers})
 })
 console.log('Passed Vercel API and hosted-database contract.')
}finally{await rm(directory,{recursive:true,force:true})}
