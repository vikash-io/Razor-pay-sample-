import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
process.env.RAZORPAY_KEY_ID='rzp_test_fake'
process.env.RAZORPAY_KEY_SECRET='test-secret'
const {handle}=await import('./server.js')
async function post(url,data){
  const req=Object.assign([JSON.stringify(data)],{url,method:'POST',headers:{'content-type':'application/json'}})
  let status,result
  await handle(req,{writeHead(code){status=code;return this},end(body){result=JSON.parse(body)}})
  return {status,...result}
}
test('server owns price and verifies signature, amount and capture',async t=>{
  const payment={id:'pay_1',order_id:'order_1',amount:500,currency:'INR',status:'authorized'}
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/orders')){
      assert.equal(JSON.parse(options.body).amount,500)
      return Response.json({id:JSON.parse(options.body).notes.size==='A4'?'order_1':'order_'+JSON.parse(options.body).notes.size})
    }
    return Response.json(payment)
  })
  assert.equal((await post('/api/order',{size:'other'})).status,400)
  assert.equal((await post('/api/order',{size:'A4',amount:1,live:false})).status,409)
  assert.equal((await post('/api/order',{size:'A4',amount:500,live:true})).status,409)
  for(const size of ['A3','A2'])assert.equal((await post('/api/order',{size,amount:500,live:false})).amount,500)
  const {receipt}=await post('/api/order',{size:'A4',amount:500,live:false})
  const input={receipt,razorpay_order_id:'order_1',razorpay_payment_id:'pay_1',razorpay_signature:'0'.repeat(64)}
  const verify=()=>post('/api/verify',input)
  assert.equal((await verify()).status,403)
  input.razorpay_signature=createHmac('sha256','test-secret').update('order_1|pay_1').digest('hex')
  assert.equal((await verify()).captured,false)
  payment.status='captured'
  assert.equal((await verify()).captured,true)
  payment.amount=1
  assert.equal((await verify()).status,409)
})
