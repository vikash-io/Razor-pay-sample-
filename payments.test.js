import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,sheets,columns} from './payments.js'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('missed checkout, restart, duplicate callbacks, interrupted append and retry',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'forma-'))
  const file=join(dir,'test.sqlite')
  let db=ledger('test',false,dir)
  db.add('receipt','order_123',500,'A4')
  const p={id:'pay_123',order_id:'order_123',amount:500,currency:'INR',created_at:1700000000,method:'upi',status:'captured',notes:{customer_name:'=1+1'}}
  const order=db.get('receipt')
  assert.equal(db.capture(order,{...p,status:'authorized'}),false)
  assert.equal(db.capture(order,{...p,amount:1}),false)
  db.close()
  const edit=new DatabaseSync(file)
  edit.exec('UPDATE orders SET next=0')
  edit.close()
  db=ledger('test',false,dir)
  await db.reconcile(async path=>{
    assert.equal(path,'orders/order_123/payments')
    return {items:[p]}
  })
  assert.equal(db.pending().length,1)
  db.capture(order,p)
  assert.equal(db.pending().length,1)
  assert.equal(db.pending()[0][3],5)
  let sent=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.ok(url.includes("'Test%20payments'!"))
    if(url.endsWith('A1:K1'))return Response.json({values:[columns]})
    if(url.endsWith('A2:A'))return Response.json({values:sent.map(row=>[row[0]])})
    assert.match(url,/valueInputOption=RAW/)
    sent.push(...JSON.parse(opts.body).values)
    throw Error('Response lost')
  })
  const write=sheets('sample','test',async()=>'mock')
  await assert.rejects(write(db.pending()),/Response lost/)
  await write(db.pending())
  assert.equal(sent.length,1)
  db.sent(db.pending())
  db.capture(order,p)
  assert.equal(db.pending().length,0)
  db.close()
})
