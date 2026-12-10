import { test } from "node:test";
import assert from "node:assert/strict";
import { createRadarService } from "./radar-service.js";

const worker = (body) => new URL(`data:text/javascript,import{parentPort}from"node:worker_threads";parentPort.on("message",({id})=>{${body}});`);

test("the answer carries the time and is built once for everyone", async () => {
  const radar = createRadarService({ dataDir: ".", script: worker(`parentPort.postMessage({id,text:JSON.stringify({updated:id,trains:[]})})`) });
  const [first, second] = await Promise.all([radar.answer(), radar.answer()]);
  assert.equal(JSON.parse(first).updated, 1);
  assert.equal(JSON.parse(second).updated, 1);
  assert.ok(Math.abs(JSON.parse(first).now - Date.now() / 1000) < 5);
  await radar.close();
});

test("a build that fails is an error, and the next one is tried", async () => {
  const radar = createRadarService({ dataDir: ".", script: worker(`parentPort.postMessage(id===1?{id,error:"no data"}:{id,text:'{"updated":2}'})`) });
  await assert.rejects(radar.answer(), /no data/);
  assert.equal(JSON.parse(await radar.answer()).updated, 2);
  await radar.close();
});
