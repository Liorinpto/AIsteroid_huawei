import { existsSync } from 'node:fs'
import { join } from 'node:path'
const home=process.env.DEVECO_HOME
const checks={
 'Node.js >=22.12': Number(process.versions.node.split('.')[0])>=22,
 'DEVECO_HOME': Boolean(home && existsSync(home)),
 'Hvigor': Boolean(home && existsSync(join(home,'tools/hvigor/bin/hvigorw.js'))),
 'DevEco Node': Boolean(home && existsSync(join(home,'tools/node/node.exe'))),
 'OHPM': Boolean(home && existsSync(join(home,'tools/ohpm/bin/ohpm.bat'))),
}
for(const [name,ok] of Object.entries(checks)) console.log(`${ok?'OK':'MISSING'} ${name}`)
if(Object.values(checks).some(ok=>!ok)) {
 console.log('HAP compilation requires DevEco Studio, HarmonyOS SDK API 12 and signing configured in the IDE. Web builds/tests can run separately.')
 process.exitCode=1
}
