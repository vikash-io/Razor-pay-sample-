import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {paymentRow,sheets} from './sheets.js'
export {columns,sheets} from './sheets.js'
export function ledger(mode, memory=false, dir='.private'){
  if(!memory)mkdirSync(dir,{recursive:true,mode:0o700})
  const db=new DatabaseSync(memory?':memory:':dir+'/'+mode+'.sqlite')
  db.exec(`CREATE TABLE IF NOT EXISTS orders(
    receipt TEXT PRIMARY KEY,id TEXT UNIQUE,amount INTEGER,size TEXT,
    created INTEGER DEFAULT(unixepoch()), next INTEGER DEFAULT(unixepoch()+60),paid INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, payload TEXT, sent INTEGER DEFAULT 0);`)
  const get=receipt=>db.prepare('SELECT * FROM orders WHERE receipt=?').get(receipt)
  function capture(order,p){
    if(!order || !/^pay_[a-zA-Z0-9]+$/.test(p.id) || p.order_id!==order.id ||
       p.amount!==order.amount || p.currency!=='INR' || p.status!=='captured')return false
    const row=paymentRow(order,p)
    db.prepare('INSERT OR IGNORE INTO payments(id,payload) VALUES(?,?)').run(p.id,JSON.stringify(row))
    db.prepare('UPDATE orders SET paid=1 WHERE receipt=?').run(order.receipt)
    return true
  }
  return {
    get,capture,
    add(receipt,id,amount,size){
      db.prepare('INSERT INTO orders(receipt,id,amount,size) VALUES(?,?,?,?)').run(receipt,id,amount,size)
    },
    async reconcile(api){
      const due=db.prepare('SELECT * FROM orders WHERE paid=0 AND next<=unixepoch() AND created>unixepoch()-604800 ORDER BY next LIMIT 10').all()
      for(const order of due){
        db.prepare(`UPDATE orders SET next=unixepoch()+CASE WHEN created>unixepoch()-900 THEN 90
          WHEN created>unixepoch()-86400 THEN 1800 ELSE 21600 END WHERE receipt=?`).run(order.receipt)
        try{
          const result=await api('orders/'+encodeURIComponent(order.id)+'/payments')
          for(const payment of result.items)capture(order,payment)
        }catch{console.warn('Razorpay order lookup failed. Will retry.')}
      }
    },
    pending(){return db.prepare('SELECT payload FROM payments WHERE sent=0 ORDER BY rowid LIMIT 100').all().map(r=>JSON.parse(r.payload))},
    sent(rows){for(const [id] of rows)db.prepare("UPDATE payments SET sent=1,payload=NULL WHERE id=?").run(id)},
    close(){db.close()}
  }
}

export function startSync(db,mode,api){
  const append=process.env.GOOGLE_SHEET_ID && sheets(process.env.GOOGLE_SHEET_ID,mode)
  let busy=false, retry=0
  async function flush(){
    if(!append||busy||Date.now()<retry)return
    busy=true
    try{
      const rows=db.pending()
      if(rows.length){await append(rows);db.sent(rows)}
    }catch{retry=Date.now()+60000;console.warn('Sheets sync failed. Retrying in one minute.')}
    finally{busy=false}
  }
  async function tick(){
    try{await flush();await db.reconcile(api);await flush()}
    catch{console.warn('Payment reconciliation interrupted. Will retry.')}
    finally{setTimeout(tick,30000).unref()}
  }
  void tick()
  return flush
}
