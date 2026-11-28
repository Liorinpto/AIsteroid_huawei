import test from 'node:test'
import assert from 'node:assert/strict'
import { createBridge } from '../patient-app/src/mobile/harmony.js'
import { createTransport } from '../patient-app/src/mobile/transport.js'
import { normalizeServerUrl } from '../patient-app/src/mobile/serverConfig.js'

function harness() {
  const calls=[]
  const scope={ AisteriodNative:{postMessage(message){calls.push(JSON.parse(message))}} }
  return { scope, calls, bridge:createBridge(scope) }
}
test('native replies are correlated when requests finish out of order',async()=>{
  const {scope,calls,bridge}=harness()
  const first=bridge.call('http'),second=bridge.call('http')
  scope.__aisteriodReceive({id:calls[1].id,data:{value:2}})
  scope.__aisteriodReceive({id:calls[0].id,data:{value:1}})
  assert.deepEqual(await Promise.all([first,second]),[{value:1},{value:2}])
})
test('aborting cancels native request and ignores late reply without replay',async()=>{
  const {scope,calls,bridge}=harness(), controller=new AbortController()
  const result=bridge.call('http',{method:'POST'},{signal:controller.signal})
  controller.abort()
  await assert.rejects(result,{name:'AbortError'})
  scope.__aisteriodReceive({id:calls[0].id,data:{saved:true}})
  assert.equal(calls.length,2)
  assert.equal(calls[1].method,'cancel')
  assert.equal(calls[1].params.id,calls[0].id)
})
test('native timeout cancels once and does not retry a mutation',async()=>{
  const {calls,bridge}=harness()
  await assert.rejects(bridge.call('http',{method:'POST'},{timeout:10}),/超时/)
  assert.deepEqual(calls.map(c=>c.method),['http','cancel'])
})
test('permission error and listener disposal propagate correctly',async()=>{
  const {scope,calls,bridge}=harness(), events=[]
  const handle=await bridge.addListener('recognition',data=>events.push(data))
  scope.__aisteriodReceive({event:'recognition',data:{type:'result',text:'你好'}})
  await handle.remove()
  scope.__aisteriodReceive({event:'recognition',data:{type:'result',text:'迟到'}})
  assert.deepEqual(events,[{type:'result',text:'你好'}])
  const start=bridge.call('voiceStart')
  scope.__aisteriodReceive({id:calls[0].id,error:'没有权限',code:'PERMISSION_DENIED'})
  await assert.rejects(start,{code:'PERMISSION_DENIED'})
})
test('binary audio and Unicode JSON survive the native bridge',async()=>{
  for(const [content, type] of [[Buffer.from([0,255,128,1]),'audio/wav'],[Buffer.from('{"reply":"你好，小星"}'),'application/json']]){
    const request=createTransport({native:true,call:async()=>({status:200,headers:{'Content-Type':type},body:content.toString('base64')})})
    const response=await request('https://api.example.com/api/test')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),content)
  }
})
test('logout accepts an empty native response, API errors retain status',async()=>{
  let status=204
  const request=createTransport({native:true,call:async()=>({status,headers:{},body:''})})
  assert.equal((await request('https://api.example.com/api/auth/logout')).status,204)
  status=403
  assert.equal((await request('https://api.example.com/api/doctor/patients')).ok,false)
})
test('browser preview includes credentials while native requests retain PATCH payload',async()=>{
  const body=JSON.stringify({emojiMatchLevel:4})
  const native=createTransport({native:true,call:async(method,params)=>{
    assert.equal(method,'http');assert.equal(params.method,'PATCH');assert.equal(params.body,body)
    return {status:200,headers:{},body:''}
  }})
  await native('https://api.example.com/api/doctor/settings',{method:'PATCH',body})
  const browser=createTransport({native:false,browserFetch:async(_url,options)=>{assert.equal(options.credentials,'include');return new Response('ok')}})
  await browser('/api/auth/me')
})
test('release refuses HTTP and debug only allows private LAN origins',()=>{
  assert.throws(()=>normalizeServerUrl('http://192.168.1.2:3001'))
  assert.equal(normalizeServerUrl('http://192.168.1.2:3001',true),'http://192.168.1.2:3001')
  for(const address of ['http://10.attacker.com','http://8.8.8.8','https://user:secret@example.com','https://api.example.com/api']) assert.throws(()=>normalizeServerUrl(address,true))
})
