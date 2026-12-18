const $=s=>document.querySelector(s)
const canvas=$('canvas'), gallery=$('.gallery'), dialog=$('dialog'), buy=$('#buy'), action=$('#action')
function draw(el){
  const c=el.getContext('2d')
  c.scale(el.width/1000,el.height/1414)
  c.fillStyle='#f5eddc'
  c.fillRect(0,0,1000,1414)
  c.fillStyle='#e95521'
  c.beginPath();c.arc(555,469,263,0,Math.PI*2);c.fill()
  c.save()
  c.beginPath();c.rect(62,65,876,1100);c.clip()
  const colors=['#b5ab95','#918a79','#656961','#414843','#272f2d','#151c1c']
  colors.forEach((color,i)=>{
    function ridge(x){
      return 564+i*91+90*Math.sin(x*.005+i*2.9)+34*Math.cos(x*.010+i)+9*Math.sin(x*.04+i)+3*Math.sin(x*.13)
    }
    c.fillStyle=color;c.beginPath();c.moveTo(60,1200)
    for(let x=60;x<=940;x++)c.lineTo(x,ridge(x))
    c.lineTo(940,1200);c.fill()
    c.strokeStyle='#f3dfb54d';c.lineWidth=1.4
    for(let j=0;j<42;j++){
      c.beginPath()
      for(let x=60;x<=940;x+=3)c.lineTo(x,ridge(x+j*.75)+j*7+Math.sin(x*.016+j*.1)*j*.9)
      c.stroke()
    }
  })
  c.restore()
  c.fillStyle='#1c201e';c.font='66px Georgia';c.fillText('Quiet Peaks',62,1285)
  c.font='22px Arial';c.fillText('F O R M A    S T U D I O',65,1342)
  c.textAlign='right';c.fillText('Nº  01   /   03',938,1342)
  c.fillStyle='#de5022';c.fillRect(891,1226,47,59)
  c.fillStyle='#f5eddc';c.font='bold 36px serif';c.fillText('山',933,1267)
  const pixels=c.getImageData(0,0,el.width,el.height), data=pixels.data
  for(let i=0;i<data.length;i+=4){
    const d=(Math.random()-.5)*37
    data[i]+=d;data[i+1]+=d;data[i+2]+=d
  }
  c.putImageData(pixels,0,0)
}
draw(canvas)
let view=0
function show(n){
  view=(n+3)%3;gallery.dataset.view=view
  $('#dots').innerHTML=[0,1,2].map(i=>'<i class="'+(i===view?'active':'')+'"></i>').join('')
}
show(0)
$('#next').onclick=()=>show(view+1)
$('#prev').onclick=()=>show(view-1)
$('#close').onclick=()=>dialog.close()
dialog.onclose=()=>{dialog.className='';$('.frame').append(canvas)}
$('#zoom').onclick=()=>{dialog.className='art';dialog.append(canvas);dialog.showModal()}
function modal(title,body,label='Got it',fn=()=>dialog.close()){
  $('h2').textContent=title;$('dialog p').textContent=body
  action.textContent=label;action.onclick=fn
  dialog.showModal()
}
$('#guide').onclick=()=>modal('Print sizes','A4     21 × 29.7 cm\nA3     29.7 × 42 cm\nA2     42 × 59.4 cm')
let size='A4',config
function update(){
  $('#price').textContent='₹'+config.prices[size]/100
  buy.textContent='Pay '+$('#price').textContent+' with Razorpay'
  buy.disabled=false
}
for(const button of document.querySelectorAll('#sizes button'))button.onclick=()=>{
  if(buy.disabled)return
  $('[aria-pressed=true]').setAttribute('aria-pressed','false')
  button.setAttribute('aria-pressed','true');size=button.textContent;update()
}
async function api(path,body){
  const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  if(!r.ok)throw Error('Request failed')
  return r.json()
}
api('config').then(data=>{
  config=data
  $('#mode').textContent=data.live?'Live mode':data.preview?'Preview mode':'Test mode'
  $('#note').textContent=data.live?'Live checkout · Real payment':data.preview?'Local preview · No real charges':'Secure test checkout by Razorpay'
  $('#mode').onclick=()=>modal($('#mode').textContent,data.live?'Completing checkout will charge the amount shown through Razorpay.':data.preview?'Checkout is simulated locally. Add Razorpay test keys to .env and restart the server to use Razorpay Checkout.':'Razorpay test keys are active. No real money moves.')
  update()
}).catch(()=>{buy.textContent='Store unavailable — reload page'})
function complete(selected,preview){
  modal(config.live?'Payment received':preview?'Preview complete':'Test payment captured','Quiet Peaks · '+selected+(config.live?'\nPayment confirmed.':'\nNo money was charged.'),'Download PNG',()=>{
    action.textContent='Preparing…';action.disabled=true
    const file=document.createElement('canvas')
    ;[file.width,file.height]={A4:[2480,3508],A3:[3508,4961],A2:[4961,7016]}[selected]
    draw(file)
    file.toBlob(blob=>{
      action.disabled=false;action.textContent='Download PNG'
      if(!blob){$('dialog p').textContent='Could not generate the file on this device.';return}
      const link=document.createElement('a')
      link.download='Quiet-Peaks-'+selected+'.png';link.href=URL.createObjectURL(blob);link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    })
  })
}
async function loadCheckout(){
  if(window.Razorpay)return
  await new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='https://checkout.razorpay.com/v1/checkout.js'
    script.onload=resolve;script.onerror=reject;document.head.append(script)
  })
}
buy.onclick=async()=>{
  const selected=size
  if(config.preview)return modal('Preview checkout','Quiet Peaks · '+size+' · '+$('#price').textContent+'\nThis local simulation skips Razorpay. No payment details are needed.','Simulate success',()=>complete(selected,true))
  buy.disabled=true;buy.textContent='Opening checkout…'
  try{
    await loadCheckout()
    const {id,key,receipt,amount,currency}=await api('order',{size,live:config.live,amount:config.prices[size]})
    async function verify(response){
      if(dialog.open)dialog.close()
      buy.textContent='Verifying payment…';buy.disabled=true
      try{
        const result=await api('verify',{...response,receipt})
        if(result.captured)complete(selected,false)
        else modal('Payment pending','Capture has not been confirmed. Keep this order ID and check again before retrying payment. '+id,'Check again',()=>verify(response))
      }catch{
        modal('Verification unavailable','Verify the payment status before paying again. Order '+id,'Retry verification',()=>verify(response))
      }finally{update()}
    }
    new window.Razorpay({key,order_id:id,amount,currency,name:'Forma',description:'Quiet Peaks · '+selected,handler:verify,theme:{color:'#20211e'},modal:{ondismiss:update}}).open()
  }catch{
    update();modal('Checkout unavailable','Refresh the page to check the current price and payment mode, then try again.')
  }
}
