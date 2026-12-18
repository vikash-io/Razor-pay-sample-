export const {RAZORPAY_KEY_ID:key, RAZORPAY_KEY_SECRET:secret, PORT=3000}=process.env
export const live=key?.startsWith('rzp_live_') ?? false
if ((key || secret) && (!(live || key?.startsWith('rzp_test_')) || !secret)) throw Error('Set both Razorpay credentials in .env.')
export const mode=live?'live':'test'
export const prices={A4:500,A3:500,A2:500}
export async function razorpay(path,body){
  const response=await fetch('https://api.razorpay.com/v1/'+path,{
    method:body?'POST':'GET',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
    body:JSON.stringify(body)
  })
  if(!response.ok) throw Error('Gateway error '+response.status)
  return response.json()
}
