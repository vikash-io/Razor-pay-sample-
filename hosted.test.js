import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac,generateKeyPairSync} from 'node:crypto'
process.env.RAZORPAY_KEY_ID='rzp_test_mock'
process.env.RAZORPAY_KEY_SECRET='mock'
process.env.CRON_SECRET='local-test'
process.env.GOOGLE_SHEET_ID='sample'
const private_key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'})
process.env.GOOGLE_SERVICE_ACCOUNT_JSON=JSON.stringify({private_key,client_email:'example@example.invalid'})
const {route}=await import('./hosted.js')
const {columns}=await import('./sheets.js')
async function call(action,body,authorization){
  let status,data
  await route(action)({method:body?'POST':'GET',body,headers:{'content-type':'application/json',authorization}},
    {writeHead(code){status=code;return this},end(v){data=JSON.parse(v)}})
  return {status,...data}
}
test('Vercel checkout verifies receipts across requests and reconciles missed payments',async t=>{
  let order,rows=[]
  const payment={id:'pay_demo',order_id:'order_demo',amount:500,currency:'INR',status:'captured',created_at:1700000000}
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/orders')){
      order={...JSON.parse(options.body),id:'order_demo',status:'paid'}
      return Response.json(order)
    }
    if(url.endsWith('/orders/order_demo'))return Response.json(order)
    if(url.endsWith('/payments/pay_demo'))return Response.json(payment)
    if(url.includes('/orders?'))return Response.json({items:[order]})
    if(url.endsWith('/order_demo/payments'))return Response.json({items:[payment]})
    if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'mock'})
    if(url.endsWith('A1:K1'))return Response.json({values:[columns]})
    if(url.endsWith('A2:A'))return Response.json({values:rows.map(r=>[r[0]])})
    if(url.includes(':append?')){
      const values=JSON.parse(options.body).values
      rows.push(...values)
      return Response.json({updates:{updatedRows:values.length}})
    }
    throw Error('Unexpected request')
  })
  assert.equal((await call('config')).live,false)
  const input={size:'A4',live:false,amount:500}
  assert.equal((await call('order',{...input,amount:1})).status,409)
  const {id,receipt}=await call('order',input)
  assert.equal(order.amount,500)
  const response={receipt,razorpay_order_id:id,razorpay_payment_id:payment.id,
    razorpay_signature:createHmac('sha256','mock').update(id+'|'+payment.id).digest('hex')}
  assert.equal((await call('verify',{...response,receipt:'invalid'})).status,403)
  assert.equal((await call('verify',{...response,razorpay_signature:'bad'})).status,403)
  assert.equal((await call('verify',response)).captured,true)
  assert.equal(rows[0][3],5)
  assert.equal((await call('sync')).status,403)
  assert.equal((await call('sync',null,'Bearer local-test')).checked,1)
  assert.equal(rows.length,1)
  rows=[]
  await call('sync',null,'Bearer local-test')
  assert.equal(rows.length,1)
})
