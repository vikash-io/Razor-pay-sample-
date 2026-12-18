import {ledger,startSync} from './payments.js'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto'

import {key,secret,PORT,mode,live,prices,razorpay} from './gateway.js'
const orders=ledger(mode,!import.meta.main)
const flush=import.meta.main && key ? startSync(orders,mode,razorpay) : null
export async function handle(req,res){
  const send=(status,data)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data))
  try {
    const path=req.url
    if(req.method==='GET'){
      if(path==='/api/config') return send(200,{preview:!key,live,prices})
      const type=/^\/(about|pricing|terms|privacy|shipping|refunds|contact)\.html$/.test(path)?'text/html':new Map([['/','text/html'],['/style.css','text/css'],['/app.js','text/javascript']]).get(path)
      if(!type)return send(404,{})
      const file=await readFile(new URL('./public'+(path==='/'?'/index.html':path),import.meta.url))
      return res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(file)
    }
    if(req.method!=='POST'||req.headers['content-type']!=='application/json'||!key)return send(403,{})
    let raw=''
    for await(const part of req){raw+=part;if(raw.length>4096)return send(413,{})}
    let input
    try{input=JSON.parse(raw) || {}}catch{return send(400,{})}
    if(path==='/api/order'){
      const {size}=input
      if(typeof size!=='string'||!Object.hasOwn(prices,size))return send(400,{})
      if(input.live!==live || input.amount!==prices[size])return send(409,{})
      const receipt=randomUUID(), amount=prices[size], currency='INR'
      const {id}=await razorpay('orders',{amount,currency,receipt,notes:{product:'Quiet Peaks',size}})
      if(!id)throw Error('Missing order ID')
      orders.add(receipt,id,amount,size)
      return send(200,{id,key,receipt,amount,currency})
    }
    if(path==='/api/verify'){
      const {receipt,razorpay_payment_id:payment,razorpay_signature:sig,razorpay_order_id:id}=input
      const order=orders.get(receipt)
      if(!order||order.id!==id||typeof payment!=='string'||!/^pay_[a-zA-Z0-9]+$/.test(payment)||typeof sig!=='string'||!/^\w{64}$/.test(sig))return send(400,{})
      const expected=createHmac('sha256',secret).update(order.id+'|'+payment).digest('hex')
      if(!timingSafeEqual(Buffer.from(expected),Buffer.from(sig)))return send(403,{})
      const p=await razorpay('payments/'+payment)
      if(p.id!==payment||p.order_id!==order.id||p.amount!==order.amount||p.currency!=='INR')return send(409,{})
      const captured=orders.capture(order,p)
      if(captured)void flush?.()
      return send(200,{captured})
    }
    send(404,{})
  } catch(e){console.error(e.message);send(502,{})}
}
if(import.meta.main) createServer(handle).listen(PORT,'127.0.0.1',()=>console.log('Forma http://127.0.0.1:'+PORT))
