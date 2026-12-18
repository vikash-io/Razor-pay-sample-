// Stateless Vercel handlers. Razorpay holds the order across cold starts.
import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'
import {key,live,mode,prices,razorpay,secret} from './gateway.js'
import {paymentRow,sheets} from './sheets.js'

function same(a,b){
  return typeof a==='string' && Buffer.byteLength(a)===Buffer.byteLength(b)
    && timingSafeEqual(Buffer.from(a),Buffer.from(b))
}
const sign=text=>createHmac('sha256',secret).update(text).digest('hex')
const validOrder=o=>o?.notes?.source==='forma-vercel' && Object.hasOwn(prices,o.notes.size)
  && o.amount===prices[o.notes.size] && o.currency==='INR'
const matches=(o,p)=>p.order_id===o.id && p.amount===o.amount && p.currency===o.currency
const write=rows=>sheets(process.env.GOOGLE_SHEET_ID,mode)(rows)
const row=(order,p)=>paymentRow({size:order.notes.size,created:order.created_at},p)

// Catch missed browser callbacks and transient Sheets failures on the next daily run.
async function reconcile(){
  const until=Math.floor(Date.now()/1000), from=until-7*86400
  let checked=0
  for(let skip=0; ; skip+=100){
    const {items}=await razorpay('orders?from='+from+'&to='+until+'&count=100&skip='+skip)
    const rows=[]
    for(const order of items.filter(o=>validOrder(o)&&o.status==='paid')){
      const payments=await razorpay('orders/'+order.id+'/payments')
      for(const p of payments.items){
        if(matches(order,p)&&p.status==='captured')rows.push(row(order,p))
      }
    }
    if(rows.length)await write(rows)
    checked+=rows.length
    if(items.length<100)return checked
  }
}

export function route(action){
  return async (req,res)=>{
    const send=(code,body={})=>res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(body))
    try{
      if(action==='config' && req.method==='GET')return send(200,{preview:!key,live,prices})
      if(!key)return send(403)
      if(action==='sync'){
        const token=process.env.CRON_SECRET
        if(req.method!=='GET'||!token||!same(req.headers.authorization,'Bearer '+token))return send(403)
        return send(200,{checked:await reconcile()})
      }
      if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json')return send(405)
      const input=req.body
      if(!input||typeof input!=='object'||JSON.stringify(input).length>4096)return send(400)
      if(action==='order'){
        const {size}=input
        if(typeof size!=='string'||!Object.hasOwn(prices,size))return send(400)
        const amount=prices[size], currency='INR'
        if(input.amount!==amount||input.live!==live)return send(409)
        const {id}=await razorpay('orders',{amount,currency,receipt:randomUUID(),notes:{source:'forma-vercel',product:'Quiet Peaks',size}})
        if(!id)throw Error('Missing order')
        return send(200,{key,id,amount,currency,receipt:sign('forma:'+id)})
      }
      if(action!=='verify')return send(404)
      const {receipt,razorpay_payment_id:payment,razorpay_signature:sig,razorpay_order_id:id}=input
      if(typeof id!=='string'||!/^order_[a-zA-Z0-9]+$/.test(id)||typeof payment!=='string'||!/^pay_[a-zA-Z0-9]+$/.test(payment))return send(400)
      if(!same(receipt,sign('forma:'+id))||!same(sig,sign(id+'|'+payment)))return send(403)
      const [order,p]=await Promise.all([razorpay('orders/'+id),razorpay('payments/'+payment)])
      if(!validOrder(order)||order.id!==id||p.id!==payment||!matches(order,p))return send(409)
      const captured=p.status==='captured'
      if(captured){
        try{await write([row(order,p)])}
        catch{console.warn('Sheet write pending daily reconciliation')}
      }
      return send(200,{captured})
    }catch{ return send(502,{error:'Upstream request failed'}) }
  }
}
