// Cross-app regression: isolated SQLite + headless Chrome, no live AI calls.
// Run after building both apps: npm run test:split
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temp = await mkdtemp(join(tmpdir(), 'aisteriod-split-browser-'))
const serverRoot = process.env.AISTERIOD_SERVER_ROOT || join(root, 'server')
const serverRequire = createRequire(join(serverRoot, 'package.json'))
const screenshots = join(root, '.browser-test-profile', 'split')
await mkdir(screenshots, { recursive: true })
Object.assign(process.env, {
  DATABASE_URL: `file:${join(temp, 'test.db').replaceAll('\\', '/')}`,
  NODE_ENV: 'test', AI_INTERACTION_PROVIDER: 'deterministic', AI_DOCTOR_PROVIDER: 'deterministic',
  AI_MEMORY_PROVIDER: 'deterministic', TTS_PROVIDER: 'browser', QWEN_API_KEY: '',
})
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function run(args) {
  const child = spawn(process.execPath, args, { cwd: serverRoot, env: process.env, stdio: 'pipe', windowsHide: true })
  let output = ''
  child.stdout.on('data', (data) => { output += data })
  child.stderr.on('data', (data) => { output += data })
  const [code] = await once(child, 'exit')
  assert.equal(code, 0, output)
}
let server, doctorServer, browser, socket, prisma
try {
  await writeFile(join(temp, 'test.db'), '')
  await run([serverRequire.resolve('prisma/build/index.js'), 'migrate', 'deploy'])
  await run(['prisma/seed.js'])
  console.log('Database prepared')
  prisma = (await import(pathToFileURL(join(serverRoot, 'src/db/prisma.js')))).default
  const { createUser } = await import(pathToFileURL(join(serverRoot, 'src/services/authService.js')))
  const password = 'browser-difficulty-password'
  const doctor = await createUser({ username: 'preview.doctor', password, displayName: '林医生', role: 'DOCTOR' })
  const patient = await createUser({ username: 'preview.patient', password, displayName: '小宇', role: 'PATIENT' })
  const other = await createUser({ username: 'preview.other', password, displayName: '安安', role: 'PATIENT' })
  await prisma.careAssignment.createMany({ data: [patient, other].map((user) => ({ clinicianId: doctor.id, patientId: user.id })) })
  const express = serverRequire('express')
  const app = express()
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let origin = `http://127.0.0.1:${server.address().port}`
  const patientOrigin = origin
  const doctorApp = express()
  doctorServer = doctorApp.listen(0, '127.0.0.1')
  await once(doctorServer, 'listening')
  const doctorOrigin = 'http://127.0.0.1:' + doctorServer.address().port
  process.env.ALLOWED_ORIGINS = patientOrigin + ',' + doctorOrigin
  const { createApp } = await import(pathToFileURL(join(serverRoot, 'src/app.js')))
  app.post('/api/ai/speech', (req, res) => res.json({ provider: 'browser' }))
  const api = createApp()
  app.use((req, res, next) => req.path.startsWith('/api/') ? api(req, res, next) : next())
  app.use(express.static(join(root, 'patient-app/dist')))
  app.get(/.*/, (req, res) => res.sendFile(join(root, 'patient-app/dist/index.html'), { dotfiles: 'allow' }))
  doctorApp.use((req,res,next)=>req.path.startsWith('/api/') ? api(req,res,next) : next())
  doctorApp.use(express.static(join(root,'doctor-app/dist')))
  doctorApp.get(/.*/, (req,res)=>res.sendFile(join(root,'doctor-app/dist/index.html'),{dotfiles:'allow'}))

  browser = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${join(temp, 'chrome')}`, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  browser.on('error', (error) => { console.error(error.message) })
  let port
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(join(temp, 'chrome/DevToolsActivePort'), 'utf8')).split('\n')[0]); break } catch { await delay(100) }
  }
  assert.ok(port, 'Headless Chrome did not start')
  console.log('Chrome debugging port', port)
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10000) })).json()
  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl)
  await Promise.race([once(socket, 'open'), delay(10000).then(() => { throw new Error('CDP socket open timed out') })])
  console.log('CDP connected')
  let sequence = 0
  const pending = new Map()
  const errors = []
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const task = pending.get(message.id)
      pending.delete(message.id)
      if (task) message.error ? task.reject(message.error) : task.resolve(message.result)
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
  })
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)) }, 15000)
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value) }, reject: error => { clearTimeout(timer); reject(error) } })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
    assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description)
    return result.result.value
  }
  const waitFor = async (expression) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return
      await delay(100)
    }
    throw new Error(`Timed out: ${expression}\n${await evaluate('document.body.innerText')}`)
  }
  const navigate = async (path) => {
    await call('Page.navigate', { url: origin + '/#' + path })
    await waitFor('document.readyState === "complete"')
  }
  const clickText = (text) => evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === ${JSON.stringify(text)}).click()`)
  const capture = async (name) => {
    await delay(250)
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
    await writeFile(join(screenshots, name), Buffer.from(data, 'base64'))
  }


  await call('Runtime.enable')
  await call('Page.enable')
  if (process.env.HARMONY_BRIDGE_MOCK === '1') {
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `
      // Browser implementation of the bridge protocol, NOT an ArkTS/device test.
      for (const role of ['patient','doctor']) localStorage.setItem('com.aisteriod.hw.'+role+'.server.v1', location.origin);
      const activeNativeRequests = new Map();
      window.AisteriodNative = { postMessage(serialized) {
        const message = JSON.parse(serialized), p = message.params;
        const receive = (data) => window.__aisteriodReceive?.({id:message.id,data});
        const fail = (error) => window.__aisteriodReceive?.({id:message.id,error:error.message});
        if (message.method === 'http') {
          const controller = new AbortController(); activeNativeRequests.set(message.id, controller);
          fetch(p.url,{method:p.method,headers:p.headers,body:p.body || undefined,credentials:'include',signal:controller.signal,redirect:'error'})
            .then(async response => {
              const bytes = new Uint8Array(await response.arrayBuffer());
              let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
              receive({status:response.status,headers:{'content-type':response.headers.get('content-type') || ''},body:btoa(binary)});
            }).catch(fail).finally(()=>activeNativeRequests.delete(message.id));
        } else if(message.method === 'clearCookies') fetch('/api/auth/logout',{method:'POST'}).then(()=>receive({}),fail);
        else if(message.method === 'networkStatus') receive({connected:true});
        else if(message.method === 'cancel') { activeNativeRequests.get(p.id)?.abort(); receive({}); }
        else if(message.method === 'exit') { window.__exitRequested = true; receive({}); }
        else receive({});
      }};
    ` })
  }
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {}, speak(u) { setTimeout(() => { u.onstart?.(); u.onend?.() }, 20) } } }); window.SpeechRecognition=undefined; window.webkitSpeechRecognition=undefined;" })
  const setInput = async (selector, value) => {
    await waitFor('Boolean(document.querySelector(' + JSON.stringify(selector) + '))')
    await evaluate('(() => { const el=document.querySelector(' + JSON.stringify(selector) + '); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,' + JSON.stringify(value) + '); el.dispatchEvent(new Event("input",{bubbles:true})); })()')
  }
  const submit = () => evaluate("document.querySelector('[data-mobile-dialog] form').requestSubmit()")
  const homeReady = role => waitFor('Boolean(document.querySelector(\'[data-app-role="' + role + '"] [data-app-entry]:not(:disabled)\'))')
  const openLogin = async () => {
    await evaluate("document.querySelector('[data-app-entry]').click()")
    await waitFor("Boolean(document.querySelector('[data-mobile-dialog]'))")
  }
  const fillLogin = async username => {
    await setInput('input[placeholder="用户名"]', username)
    await setInput('input[placeholder="密码"]', password)
    await submit()
  }
  const sessionStatus = () => evaluate("fetch('/api/auth/me').then(r=>r.status)")
  const noOverflow = async () => assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true)
  const signInDirect = username => evaluate("fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:" + JSON.stringify(username) + ",password:" + JSON.stringify(password) + "})}).then(r=>r.status)")
  const registerAccount = async (key, role) => {
    await openLogin()
    await clickText('注册')
    await setInput('input[placeholder^="用户名（"]', 'new.' + key)
    await setInput('input[placeholder^="昵称"]', '新' + key)
    await setInput('input[placeholder="密码（至少 10 位）"]', password)
    await setInput('input[placeholder="确认密码"]', password)
    await submit()
    await waitFor('location.hash.slice(1) === "/' + key + '"')
    assert.equal(await evaluate("fetch('/api/auth/me').then(r=>r.json()).then(d=>d.user.role)"), role)
  }
  origin = patientOrigin
  await navigate('/patient/games')
  await homeReady('PATIENT')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await evaluate("document.querySelectorAll('[data-app-entry]').length"), 1)
  assert.equal(await evaluate("document.body.innerText.includes('医生工作台')"), false)
  await noOverflow()
  await capture('patient-home.png')
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: true })
  await noOverflow()
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await openLogin()
  await fillLogin('preview.doctor')
  await waitFor("document.body.innerText.includes('请使用患者账号登录')")
  assert.equal(await sessionStatus(), 401)
  await fillLogin('preview.patient')
  await waitFor("(location.hash.slice(1) || '/') === '/patient'")
  // A native watch is represented only by API calls; the phone UI is real React.
  const watchPost = async (path, body, token = '') => {
    const response = await fetch(patientOrigin + '/api/watch' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
    const data = await response.json()
    assert.ok(response.ok, JSON.stringify(data))
    return data
  }
  const pairing = await watchPost('/pairings', { name: '浏览器联调手表' })
  await navigate('/patient/watch')
  await setInput('input[aria-label="手表绑定码"]', pairing.code)
  await clickText('确认绑定')
  await waitFor("document.body.innerText.includes('已确认，请在手表上检查绑定')")
  const watchToken = (await watchPost('/pairings/poll', { secret: pairing.secret })).token
  const watchSession = (await watchPost('/sessions', { clientRequestId: 'browser-watch' }, watchToken)).session.id
  await watchPost('/sessions/' + watchSession + '/samples', { samples: [
    { clientSampleId: 'browser-heart', measuredAt: new Date().toISOString(), status: 'VALID', bpm: 78, wearState: 'WORN' },
    { clientSampleId: 'browser-gap', measuredAt: new Date().toISOString(), status: 'NO_READING', bpm: null, wearState: 'UNKNOWN' },
  ] }, watchToken)
  await watchPost('/sessions/' + watchSession + '/metrics', { samples: [
    { clientSampleId: 'browser-steps', metric: 'STEPS', measuredAt: new Date().toISOString(), value: 8, unit: 'count', status: 'VALID', source: 'SENSOR_SERVICE', segmentId: 'browser-segment' },
    { clientSampleId: 'browser-wear', metric: 'WEAR_STATE', measuredAt: new Date().toISOString(), value: 1, unit: 'state', status: 'VALID', source: 'SENSOR_SERVICE', segmentId: 'browser-segment' },
  ] }, watchToken)
  await watchPost('/sessions/' + watchSession + '/interactions', { clientRequestId: 'browser-turn', userText: '今天在手表上和你聊花园。' }, watchToken)
  await watchPost('/sessions/' + watchSession + '/finish', {}, watchToken)
  await clickText('刷新设备与记录')
  await waitFor("document.body.innerText.includes('浏览器联调手表') && document.body.innerText.includes('已结束')")
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('已结束')).click()")
  await waitFor("document.body.innerText.includes('今天在手表上和你聊花园。') && document.body.innerText.includes('暂无读数') && document.body.innerText.includes('本段采集步数')")
  await noOverflow(); await capture('patient-watch.png')
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: true })
  await noOverflow()
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await navigate('/patient/companion')
  await waitFor("document.body.innerText.includes('今天在手表上和你聊花园。') && Boolean(document.querySelector('input[type=checkbox]'))")
  await noOverflow(); await capture('patient-companion.png')
  await clickText('查看记录')
  await waitFor("document.body.innerText.includes('体征与活动记录')")
  await clickText('保存偏好')
  await waitFor("document.body.innerText.includes('偏好已保存')")
  console.log('PASS watch binding, observations, unified timeline and preferences')
  await navigate('/patient/games')
  await waitFor("document.body.innerText.includes('训练难度已同步')")
  await noOverflow()
  for (const route of ['/object-game','/emoji-game','/color-game','/classification-game']) {
    await navigate(route)
    await waitFor("document.body.innerText.includes('当前训练')")
    await noOverflow()
  }
  await navigate('/patient/ai-chat')
  await waitFor("document.body.innerText.includes('离线演示回复')")
  await navigate('/doctor')
  await homeReady('PATIENT')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await signInDirect('preview.doctor'), 200)
  await navigate('/patient/games')
  await homeReady('PATIENT')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await sessionStatus(), 401)
  await registerAccount('patient', 'PATIENT')
  origin = doctorOrigin
  await navigate('/doctor')
  await homeReady('DOCTOR')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await evaluate("document.querySelectorAll('[data-app-entry]').length"), 1)
  assert.equal(await evaluate("document.body.innerText.includes('我的训练空间')"), false)
  await noOverflow()
  await capture('doctor-home.png')
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: true })
  await noOverflow()
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await openLogin()
  await fillLogin('preview.patient')
  await waitFor("document.body.innerText.includes('请使用医生账号登录')")
  assert.equal(await sessionStatus(), 401)
  await fillLogin('preview.doctor')
  await waitFor("(location.hash.slice(1) || '/') === '/doctor'")
  await waitFor("document.body.innerText.includes('关联患者')")
  await capture('doctor-dashboard.png')
  for (const [route, text] of [['/doctor/users','患者'],['/doctor/training','训练'],['/doctor/conversations','对话']]) {
    await navigate(route)
    await waitFor('document.body.innerText.includes(' + JSON.stringify(text) + ')')
    await noOverflow()
  }
  await navigate('/doctor/difficulty')
  await waitFor("document.querySelectorAll('input[type=range]').length===4")
  await evaluate("[...document.querySelectorAll('aside button')].find(b=>b.textContent.includes('小宇')).click()")
  await waitFor("Boolean(document.querySelector('section[aria-label=\"小宇的训练难度\"] input'))")
  await evaluate("document.getElementById('emojiMatchLevel').focus()")
  await call('Input.dispatchKeyEvent', {type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35})
  await call('Input.dispatchKeyEvent', {type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35})
  assert.equal(await evaluate("document.getElementById('emojiMatchLevel').value"), '4')
  await clickText('保存设置')
  await waitFor("document.body.innerText.includes('已保存，患者下次进入游戏时将使用新的难度')")
  await capture('doctor-difficulty.png')
  await navigate('/patient/games')
  await homeReady('DOCTOR')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await signInDirect('preview.patient'), 200)
  await navigate('/doctor/training')
  await homeReady('DOCTOR')
  await waitFor("(location.hash.slice(1) || '/') === '/'")
  assert.equal(await sessionStatus(), 401)
  await registerAccount('doctor', 'DOCTOR')
  origin = patientOrigin
  await navigate('/')
  await homeReady('PATIENT')
  await openLogin()
  await fillLogin('preview.patient')
  await waitFor("(location.hash.slice(1) || '/') === '/patient'")
  await navigate('/patient/games')
  await waitFor("document.body.innerText.includes('从 6 个表情中选择')")
  await navigate('/emoji-game')
  await waitFor("document.body.innerText.includes('当前训练：挑战 · 4 级')")
  assert.equal(await evaluate("document.querySelectorAll('main .grid button').length"), 6)
  await capture('patient-doctor-synced.png')
  if (process.env.HARMONY_BRIDGE_MOCK === '1') {
    await evaluate("window.__aisteriodReceive({event:'appStateChange',data:{isActive:false}})")
    await evaluate("window.__aisteriodReceive({event:'appStateChange',data:{isActive:true}})")
    await evaluate("window.__aisteriodReceive({event:'backButton',data:{}})")
    await waitFor("location.hash === '#/'")
    await evaluate("window.__aisteriodReceive({event:'backButton',data:{}})")
    await waitFor("document.body.innerText.includes('退出星语相伴')")
    await evaluate("window.__aisteriodReceive({event:'backButton',data:{}})")
    await waitFor("!document.body.innerText.includes('退出星语相伴')")
    console.log('PASS: browser mock of Harmony bridge HTTP, session handling, app lifecycle and back gesture (not native device validation).')
  }
  assert.deepEqual(errors, [])
  console.log('PASS: separate home/routes, wrong-role login and session revocation, deep-link guards, fixed registration roles, all patient/doctor pages, cross-app difficulty sync and 320/390px layouts.')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  socket?.close()
  if (browser && browser.exitCode === null) { browser.kill(); await Promise.race([once(browser, 'exit'), delay(2000)]) }
  if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
  if (doctorServer) { doctorServer.closeAllConnections(); await new Promise(resolve=>doctorServer.close(resolve)) }
  await delay(300)
  await prisma?.$disconnect()
  // Only the unique temporary directory created by this run may be removed.
  assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep) && temp.includes('aisteriod-split-browser-'))
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
