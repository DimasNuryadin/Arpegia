import { test } from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { JSDOM } from "jsdom"
import { StudioProvider, useStudio } from "../apps/web/src/context/StudioContext.tsx"
import { applyTablatureUpdate } from "../apps/web/src/lib/tab-utils.ts"

const web = createRequire(new URL("../apps/web/package.json", import.meta.url))
const React = web("react")
const { act } = React
const { createRoot } = web("react-dom/client")

function job() {
  const note = {start_time:0, duration:1, technique:"normal", confidence:1, voice:"melody"}
  return {
    job_id:"A", status:"completed", metadata:{filename:"A.wav", key:"C", duration:1, bpm:100},
    chords:[], chord_diagrams:[], improvisations:[], arrangements:[], analysis_mode:"full",
    tablature:{
      source:"audio_transcription", ascii_tab:"", capo:0, difficulty:"Beginner",
      tuning:["E2","A2","D3","G3","B3","E4"],
      measures:[{measure_number:1, start_time:0, end_time:1, notes:[
        {...note, id:"a", string:1, fret:3, midi:67, note_name:"G4"},
        {...note, id:"b", string:2, fret:2, midi:61, note_name:"C#4"}
      ]}]
    }
  }
}
const patch = (id, string, fret) => ({notes:[{id,string,fret,technique:"normal"}]})
async function mount(t) {
  const dom = new JSDOM('<div id="app"></div>',{url:"http://localhost"})
  const originalFetch = globalThis.fetch
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.fetch = async () => { throw new Error("Unexpected network request") }
  let state
  function Consumer() { state = useStudio(); return null }
  const root = createRoot(document.getElementById("app"))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    globalThis.fetch = originalFetch
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
    delete globalThis.document
    delete globalThis.window
  })
  await act(async () => root.render(React.createElement(StudioProvider,null,React.createElement(Consumer))))
  return () => state
}

test("An offline edit survives a later successful edit", async t => {
  const state = await mount(t)
  const server = job()
  await act(async () => state().setAnalysisData(job()))
  let n=0
  globalThis.fetch = async (_,options) => {
    if (++n===1) return Response.json({error:{message:"test"}},{status:503})
    server.tablature = applyTablatureUpdate(server.tablature,JSON.parse(options.body))
    return Response.json(server)
  }
  await act(async () => state().handleUpdateTablature(patch("a",1,5)))
  await act(async () => state().handleUpdateTablature(patch("b",2,4)))
  const frets = state().activeTablature.measures[0].notes.map(n => n.fret)
  assert.deepEqual(frets,[5,4])
})

test("An old PUT cannot replace a newly selected preset", async t => {
  const state = await mount(t)
  await act(async () => state().setAnalysisData(job()))
  let finish, pending
  globalThis.fetch = (_, options) => new Promise(resolve => {
    const server = job()
    server.tablature = applyTablatureUpdate(server.tablature,JSON.parse(options.body))
    finish = () => resolve(Response.json(server))
  })
  await act(async () => {pending = state().handleUpdateTablature(patch("a",1,5))})
  await act(async () => state().handleLoadPreset("acoustic-c"))
  const preset = state().analysisData.job_id
  assert.notEqual(preset,"A")
  await act(async () => {finish(); await pending})
  assert.equal(state().analysisData.job_id,preset)
})

test("The built-in example is not labelled as an audio transcription", async t => {
  const state = await mount(t)
  await act(async () => state().handleLoadPreset("acoustic-c"))
  assert.doesNotMatch(state().activeTabTitle,/Audio Transcription/i)
})

test("The local editor keeps the source of a practice pattern", () => {
  const tab = {...job().tablature,source:"practice_pattern"}
  assert.equal(applyTablatureUpdate(tab,patch("a",1,5)).source,"practice_pattern")
})

test("Reset aborts an in-flight upload", async t => {
  const state = await mount(t)
  let signal, pending
  globalThis.fetch = (_, options) => new Promise((_,reject) => {
    signal=options.signal
    signal.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")))
  })
  await act(async () => {
    pending = state().handleFileSelected(new File([""],"cancel.wav",{type:"audio/wav"}))
  })
  await act(async () => { state().handleReset(); await pending })
  assert.equal(signal.aborted,true)
  assert.equal(state().uploadState.stage,"idle")
})

