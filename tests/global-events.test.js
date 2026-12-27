import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initGlobalEventHandlers } from '../src/js/views/global-events.js';

// Exercise the real internal-link exemption; pure anchor tests cannot see paused persistence.
test('internal navigation retains unload protection when persistence is paused or fails',()=>{
 const previous={document:globalThis.document,window:globalThis.window,location:globalThis.location,setTimeout:globalThis.setTimeout};
 const docEvents=new Map(),winEvents=new Map();let protectedWork=false,warnings=0;
 globalThis.document={documentElement:{setAttribute(){}},getElementById:()=>null,querySelector:()=>null,addEventListener:(name,fn)=>docEvents.set(name,fn)};
 globalThis.window={addEventListener:(name,fn)=>winEvents.set(name,fn)};globalThis.location={origin:'https://slashwhat.net'};globalThis.setTimeout=()=>0;
 try {
  initGlobalEventHandlers({onFlush(){},hasEntries:()=>true,canNavigate:()=>!protectedWork,onModeToggle(){}});
  const anchor={origin:'https://slashwhat.net',target:'',getAttribute:()=>'/docs.html',hasAttribute:()=>false};
  const click={target:{closest:()=>anchor}};
  const unload={preventDefault(){warnings++;}};
  docEvents.get('click')(click);winEvents.get('beforeunload')(unload);assert.equal(warnings,0);
  protectedWork=true;docEvents.get('click')(click);winEvents.get('beforeunload')(unload);assert.equal(warnings,1);
 } finally {Object.assign(globalThis,previous);}
});
