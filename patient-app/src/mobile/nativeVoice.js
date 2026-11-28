import { isHarmony, NativeVoice } from './harmony.js'
import { createNativeRecognition } from './nativeRecognition.js'
export { NativeVoice }
const HarmonyRecognition = createNativeRecognition(NativeVoice)
export function getRecognition() { return isHarmony ? HarmonyRecognition : window.SpeechRecognition || window.webkitSpeechRecognition }
