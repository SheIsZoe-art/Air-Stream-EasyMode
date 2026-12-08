import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalModel,runLocalEngine} from '../docs/local-engine.js';
test('Studio local: import, démarrage, pause, reprise, suivant, playlist et historique',async()=>{
  const model=createLocalModel();
  let active='';
  const req=async(path,data)=>{
    const headers={'x-studio-tab':'test-tab','content-type':'application/json'};
    if(active) headers['x-stream-channel']=active;
    const r=await runLocalEngine(new Request('https://studio.example/api/'+path,{headers,
      ...(data?{method:'POST',body:JSON.stringify(data)}:{})}),model);
    const out=await r.json();
    assert.ok(r.ok,JSON.stringify(out));
    return out;
  };
  const act=(action,data={})=>req('action',{action,...data});
  assert.equal((await req('session')).user.name,'Studio local');
  assert.equal((await req('state')).queue.length,0);
  for(const [fileId,title] of [['c8eaa15f-8e23-4d84-b2d0-e0afb942d94d','Premier'],['44f48d08-f6d6-4b1f-b4f3-97cc736885a0','Second']]){
    await act('import-local-file',{fileId,title,artist:'Test'});
  }
  const {tracks}=await req('simple-catalog');
  assert.equal(tracks.length,2);
  let state=await act('start-simple-stream',{tracks:tracks.map(t=>t.trackKey),name:'Set test',confirmed:true});
  active=state.activeStreamChannel;
  assert.equal(state.current.title,'Premier');
  assert.equal(state.playing,true);
  state=await act('heartbeat',{playbackId:state.playbackId,duration:15});
  assert.equal(state.history.length,1);
  assert.equal((await act('pause')).playing,false);
  assert.equal((await act('play')).playing,true);
  assert.equal((await act('next')).current.title,'Second');
  assert.equal((await act('save-simple-playlist',{name:'Set sauvegardé'})).streamPlaylists.length,1);
  assert.equal((await req('channel-history?channel='+active+'&view=tracks')).tracks.length,1);
});
