import { existsSync } from 'node:fs'
import { mkdir, readdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const role=process.argv[2], mode=process.argv[3] || 'debug'
if(!['patient','doctor','watch'].includes(role) || !['debug','release'].includes(mode)) throw new Error('Usage: node scripts/build-hap.mjs patient|doctor|watch [debug|release]')
const home=process.env.DEVECO_HOME
if(!home || !existsSync(join(home,'tools/hvigor/bin/hvigorw.js'))) throw new Error('未检测到 DevEco Studio。安装后设置 DEVECO_HOME，或用 IDE 打开对应 harmony 工程。当前不会生成或冒充 HAP。')
const sdkHome=process.env.DEVECO_SDK_HOME && existsSync(process.env.DEVECO_SDK_HOME) ? process.env.DEVECO_SDK_HOME : join(home,'sdk')
function run(command,args,cwd){return new Promise((done,fail)=>{const child=spawn(command,args,{cwd,stdio:'inherit',windowsHide:true,env:{...process.env,DEVECO_SDK_HOME:sdkHome}});child.on('error',fail);child.on('exit',code=>code===0?done():fail(new Error(`${command} exited ${code}`)))})}
// Build both frontends with the matching network policy before assembling the selected HAP.
const npm=process.env.npm_execpath
if(!npm) throw new Error('请通过 npm run hap:patient 或 hap:doctor 调用')
if(role !== 'watch') await run(process.execPath,[npm,'run',mode==='debug'?'build:debug':'build'],root)
const project=join(root,role+'-app/harmony')
const nativeNode=join(home,'tools/node/node.exe')
await run(nativeNode,[join(home,'tools/hvigor/bin/hvigorw.js'),'--mode','module','-p','product=default','-p','module=entry@default','-p',`buildMode=${mode}`,'assembleHap','--no-daemon'],project)
const dir=join(project,'entry/build/default/outputs/default')
const files=(await readdir(dir)).filter(name=>name.endsWith('.hap'))
if(!files.length) throw new Error('Hvigor 未输出 HAP，请检查 SDK 和工程配置')
await mkdir(join(root,'output'),{recursive:true})
for(const name of files){
 const output=join(root,'output',`AIsteriod-${role}-${mode}-${name}`)
 await copyFile(join(dir,name),output)
 await writeFile(output+'.sha256',createHash('sha256').update(await readFile(output)).digest('hex')+'\n')
 console.log(output)
}
console.log('仅 signed HAP 可用于相应签名设备安装；unsigned HAP 仍需签名。')
