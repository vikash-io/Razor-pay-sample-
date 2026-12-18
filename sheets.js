import {readFile} from 'node:fs/promises'
import {createSign} from 'node:crypto'

export const columns=['Payment ID','Order ID','Created (IST)','Amount (INR)','Method','Status','Product','Size','Customer name','Contact','Email']

const tokenURL='https://oauth2.googleapis.com/token'
async function accessToken(file){
  const {client_email,private_key}=JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || await readFile(file,'utf8'))
  const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url')
  const iat=Math.floor(Date.now()/1000)
  const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:client_email,aud:tokenURL,
    scope:'https://www.googleapis.com/auth/spreadsheets',iat,exp:iat+3600})
  const assertion=jwt+'.'+createSign('RSA-SHA256').update(jwt).sign(private_key,'base64url')
  const r=await fetch(tokenURL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})})
  if(!r.ok)throw Error('Google authentication failed')
  return (await r.json()).access_token
}

export function sheets(id,mode,token=()=>accessToken(process.env.GOOGLE_APPLICATION_CREDENTIALS||'.private/service-account.json')){
  if(!/^[\w-]+$/.test(id))throw Error('Invalid spreadsheet ID')
  const tab=mode==='live'?'Live payments':'Test payments'
  const base='https://sheets.googleapis.com/v4/spreadsheets/'+id+'/values/'+encodeURIComponent("'"+tab+"'!")
  return async rows=>{
    const authorization='Bearer '+await token()
    async function request(path,values){
      const r=await fetch(base+path,{method:values?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{authorization,'Content-Type':'application/json'},body:values?JSON.stringify({values}):undefined})
      if(!r.ok)throw Error('Sheets request failed '+r.status)
      return r.json()
    }
    const header=(await request('A1:K1')).values?.[0]
    if(header && !columns.every((name,i)=>name===header[i]))throw Error('Unexpected sheet columns')
    const ids=new Set(((await request('A2:A')).values||[]).map(row=>row[0]))
    const values=rows.filter(row=>!ids.has(row[0]))
    if(!header)values.unshift(columns)
    if(values.length){
      const result=await request('A:K:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',values)
      if(result.updates?.updatedRows!==values.length)throw Error('Incomplete append')
    }
  }
}


export function paymentRow(order,p){
    const date=new Date(((p.created_at || order.created)+19800)*1000).toISOString().slice(0,19).replace('T',' ')
    return [p.id,p.order_id,date,p.amount/100,p.method||'',p.status,'Quiet Peaks',order.size,
      p.notes?.customer_name||'',p.contact||'',p.email||'']
}
