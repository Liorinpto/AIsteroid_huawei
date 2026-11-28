// Structural checks are deliberately separate from an SDK compile.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
async function walk(dir){return (await Promise.all((await readdir(dir,{withFileTypes:true})).map(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]))).flat()}
for(const role of ['patient','doctor']){
 const base=join(root,role+'-app/harmony')
 for(const file of (await walk(base)).filter(p=>/\.json5?$/.test(p))) JSON.parse(await readFile(file,'utf8'))
 const app=JSON.parse(await readFile(join(base,'AppScope/app.json5'),'utf8')).app
 assert.equal(app.bundleName,`com.aisteriod.hw.${role}`)
 const mod=JSON.parse(await readFile(join(base,'entry/src/main/module.json5'),'utf8')).module
 assert.equal(mod.requestPermissions.some(p=>p.name==='ohos.permission.MICROPHONE'),role==='patient')
 const source=await readFile(join(root,role+'-app/src/App.jsx'),'utf8')
 assert.match(source,/HashRouter/)
 for(const file of (await walk(join(root,role+'-app/src'))).filter(p=>/\.(js|jsx)$/.test(p))){
  assert.doesNotMatch(await readFile(file,'utf8'),/@capacitor\//,`Android dependency: ${file}`)
 }
 const html=await readFile(join(base,'entry/src/main/resources/rawfile/web/index.html'),'utf8')
 for(const match of html.matchAll(/(?:src|href)="(\/[^"#?]+)"/g)) await readFile(join(base,'entry/src/main/resources/rawfile/web',match[1]))
 console.log(`PASS ${role}: descriptors, package identity, permissions, routing, native resource references`)
}
console.log('These checks do not compile ArkTS or validate a HAP.')
const watchBase=join(root,'watch-app/harmony')
for(const file of (await walk(watchBase)).filter(p=>/\.json5?$/.test(p))) JSON.parse(await readFile(file,'utf8'))
const watchModule=JSON.parse(await readFile(join(watchBase,'entry/src/main/module.json5'),'utf8')).module
const watchApp=JSON.parse(await readFile(join(watchBase,'AppScope/app.json5'),'utf8')).app
assert.equal(watchApp.bundleName,'com.aisteriod.hw.watch')
assert.deepEqual(watchModule.deviceTypes,['wearable'])
for(const permission of ['ohos.permission.INTERNET','ohos.permission.MICROPHONE','ohos.permission.READ_HEALTH_DATA','ohos.permission.ACTIVITY_MOTION']) assert.ok(watchModule.requestPermissions.some(p=>p.name===permission))
for(const file of ['pages/Index.ets','services/WatchController.ets','services/WatchApi.ets','services/HeartRateService.ets','services/MotionService.ets']) await readFile(join(watchBase,'entry/src/main/ets',file))
console.log('PASS watch: descriptors, distinct bundle identity, wearable target, foreground permissions and native sources (not SDK compilation)')
