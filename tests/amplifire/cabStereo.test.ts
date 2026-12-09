// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Schema } from '../../src/amplifire/schema.ts';
import { Pedal } from '../../src/amplifire/client.ts';
import { FakePedal, VirtualTransport } from '../../src/amplifire/fakePedal.ts';
import { prepareStereo, cabRecords, joinCabRecords, writeAfcb, readAfcb } from '../../src/amplifire/irprep.ts';

const schema = Schema.parse(readFileSync(new URL('../../src/amplifire/schemas/schema-c656c633.json', import.meta.url), 'utf8'));
const l = Float64Array.from({ length: 1500 }, (_, i) => i >= 60 ? Math.exp(-(i-60)/80)*Math.cos(i*.17) : 0);
const r = Float64Array.from(l, (x,i) => i >= 17 ? l[i-17]*.25 : 0);

test('linked stereo preparation agrees with Python; relative delay and gain preserved', () => {
  for (const rate of [48000, 44100]) {
    const cab = prepareStereo(l,r,rate,'PAIR').cab;
    const py = spawnSync('python3',['-c', `import sys,json\nsys.path.insert(0,sys.argv[1])\nimport irprep\na=json.load(sys.stdin)\nc,_=irprep.prepare_stereo(a['l'],a['r'],a['rate'],'PAIR')\nprint(json.dumps({'taps':c.taps,'right':c.right,'gain':c.gain}))`, join(process.env.AMPLIFIRE_NAM || join(homedir(),'projects/amplifire-nam'),'tools')], { input: JSON.stringify({ l:[...l],r:[...r],rate }),encoding:'utf8' });
    assert.equal(py.status,0,py.stderr);
    const want = JSON.parse(py.stdout);
    assert.deepEqual([...cab.taps],want.taps); assert.deepEqual([...cab.right!],want.right);
    assert.ok(Math.abs(cab.gain-want.gain)<1e-10);
    const back = readAfcb(writeAfcb(cab));
    assert.deepEqual(back.taps,cab.taps); assert.deepEqual(back.right,cab.right);
    const records = cabRecords(back,12345);
    assert.deepEqual(joinCabRecords(...records as [Uint32Array,Uint32Array]),back);
    records[1][3]++;
    assert.throws(()=>joinCabRecords(...records as [Uint32Array,Uint32Array]),/incomplete/);
  }
  assert.throws(()=>prepareStereo(l,r,48000,'bad',{minPhase:true}),/phase/);
  const silent = prepareStereo(l,new Float32Array(l.length),48000,'one').cab;
  assert.ok(silent.right!.every(x=>x===0));
});

test('pair upload publishes right first, protects occupied next slot and survives an interrupted pair', async () => {
  const p = new Pedal(new VirtualTransport(new FakePedal(schema)),schema);
  await p.connect();
  const [left,right] = cabRecords(prepareStereo(l,r,48000,'PAIR').cab,321);
  const order:number[]=[];
  const write = p.bigWrite.bind(p);
  p.bigWrite = async (words,bank,slot,progress) => { order.push(slot); return write(words,bank,slot,progress); };
  await p.cabPutPair(0,'PAIR',left,right);
  assert.deepEqual(order,[1,0]);
  const a=await p.bigGet('cab',0),b=await p.bigGet('cab',1);
  assert.ok(joinCabRecords(a!.body,b!.body).right);
  order.length=0;
  await assert.rejects(p.cabPutPair(0,'PAIR',left,right),/occupied/);
  assert.deepEqual(order,[]);
  await assert.rejects(p.cabPutPair(schema.sizes.cabs-1,'PAIR',left,right),/adjacent/);
  const [nextL,nextR]=cabRecords(prepareStereo(l,r,48000,'NEW').cab,322);
  p.bigWrite = async (words,bank,slot,progress) => { if(slot===0) throw new Error('disconnected'); return write(words,bank,slot,progress); };
  await assert.rejects(p.cabPutPair(0,'NEW',nextL,nextR,undefined,true),/disconnected/);
  const afterL=await p.bigGet('cab',0),afterR=await p.bigGet('cab',1);
  assert.throws(()=>joinCabRecords(afterL!.body,afterR!.body),/incomplete/);
});

test('1.1.2 keeps identical preset parameter indices and refuses stereo before writing', async () => {
  const old = Schema.parse(readFileSync(new URL('../../src/amplifire/schemas/schema-920b634d.json', import.meta.url), 'utf8'));
  assert.deepEqual(schema.params.map(p => [p.key, p.index, p.id, p.default]), old.params.map(p => [p.key, p.index, p.id, p.default]));
  const p = new Pedal(new VirtualTransport(new FakePedal(old)), old);
  await p.connect();
  let writes = 0;
  p.bigWrite = async () => { writes++; throw new Error('must not write'); };
  const [left, right] = cabRecords(prepareStereo(l, r, 48000, 'PAIR').cab, 321);
  await assert.rejects(p.cabPutPair(0, 'PAIR', left, right), /firmware 1.2/);
  assert.equal(writes, 0);
});
