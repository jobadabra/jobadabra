// Pin the form panel's complete DOM, return values, ordered effects and review actions before splitting its renderer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {PANEL_FILES} from '../../extension/panel-files.js';
import {catalogs} from '../../extension/i18n.js';

const JSDOM = await loadJsdom();
const read = file => fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
// Approved localization adds explicit markers, host lang and a Report label span; facts/actions remain pinned unchanged.
// Why (13 Nov 2026, owner, LinkedIn Easy Apply 4a-1; Apply QA N03): pin the pill's expanded state and the panel's labeled progress.
// Captured facts, results and effect order are checked separately from the DOM hash.
const EXPECTED = {
  "left": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "collapsed": {"dom":"41557cc01a9216421658cb0d6f2bd0864996f2042fce160ec3ef948efb126eb8","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]]]},
  "ready": {"dom":"1995724cf6275b656bbb3b8055132ffad8ad3efc52b5c4b5626d95fc10cac7d5","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "empty": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":false,"result":null,"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["overlay",false]]},
  "optional": {"dom":"5f2dcf09aa1a55a5f20b5e090f5e7345cd33c0e281079b28dcfdd79089b0051a","connected":true,"result":{"left":0,"total":0,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":0,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "small": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":false,"result":null,"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["overlay",false]]},
  "small-needs": {"dom":"ab5ce8e15128b970f2d6d706a4f884da4d324d29f332eaee8cbcb324766a57eb","connected":true,"result":{"left":1,"total":1,"busy":false,"over":false,"account":false,"list":["a"]},"state":{"counts":{"total":1,"left":1},"shown":["a"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "small-step": {"dom":"9401608348b8d6dce464de6e3862e747616c4b0902b088d2bb94c0407d4a34ba","connected":true,"result":{"left":0,"total":0,"busy":true,"over":false,"account":false,"list":[]},"state":{"counts":{"total":0,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",[]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "small-mark": {"dom":"688bb792d13c770f5c8e639c65daf89aa26eec1a94a8c2b326160c66603215d8","connected":true,"result":{"left":0,"total":0,"busy":true,"over":false,"account":false,"list":[]},"state":{"counts":{"total":0,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"Reading this page…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",[]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "password-empty": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["send",{"type":"sitePassword"}],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "password-filled": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "password-refill": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["send",{"type":"sitePassword"}],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "password-pressed": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "password-hidden": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "account-ready": {"dom":"fbd802a79984fe027b7bdd405ac4dbf0566b25e2f25e53d938a16d54ab18c3c7","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "account-sign-up": {"dom":"f16d5b70fc055ca8f3d3e4f65fa4a7334791c99134d4244a717415b3a062c8b8","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "account-sign-in": {"dom":"49084842c21bc775f81c72eceea663d727daa743819a22d551d990f6e0a3a196","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "needs-ready": {"dom":"54fcb6700975127897498caf44cde11dd543f5be793a6041c80ae756c050a672","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "needs-words": {"dom":"478b847ea3c21e70cd2d7df54d38a794633dc2f489f2002aa686a08b40f2a592","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "moved": {"dom":"35b980f9ef486802e86b59dd1b9acc952324ab4a01f735b5736bcae6873513cf","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "moved-invalid-tab": {"dom":"d9ac37e996d97e06a4e037e7be0e4e68903f1fbd81f594cef0e5b8fb1205d80d","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "night-ready": {"dom":"a226014674c7eafbaf96ecea4f15e6edd7435c3047ba4bed441fd1c6cdf7b68a","connected":true,"result":{"left":0,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "night-company": {"dom":"5ea9a941c37e6ecac33fdab000cca3252c8e9f1325587c271f34fadb5109fce1","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "job-applied": {"dom":"f4d955aaebed55b844ebf48511294588da6eedeaf26efe64baec76768492d1f4","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "job-other": {"dom":"48a26a294ae808e7302e1616560581d1120d753046c7d392a21ca2bf0f630faf","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-title": {"dom":"7b9086683c5cb341a8c25c228f2ab6351194da49f0aab2c5ee3dbe7cb0dd494b","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-running": {"dom":"27a17689e421618f9b52d03e5c3107d79dea67a6a263caf565fcdf6f5db03258","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-note": {"dom":"d6424a62ce7898c4417eb1b59c731de95e5a964aa5b627105076bdd1e33dea2b","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-input": {"dom":"8fb793926e1c54d3e796f185f3d0dad92d6bea3981f2f46a8045ecb8e6a4c5e3","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-done": {"dom":"02b87d368a810039f0f89c18c5b3322fcd086723748b35f15a2c947128ced733","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-form": {"dom":"02ae4aaaa18d9336eca2a2d6438cb41f2a0e63ac024119f6f53e5a2ba6ce9ed4","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "session-inactive": {"dom":"02ae4aaaa18d9336eca2a2d6438cb41f2a0e63ac024119f6f53e5a2ba6ce9ed4","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "filling": {"dom":"67e5a7d570814c932653a97da2ffc3a47526290a8ba436aa26bf15c6c7e08320","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "filling-ready": {"dom":"2c3a49de4986d9a450b09a65ded1f4804474786a8a0c94e45bec6936f52a34f2","connected":true,"result":{"left":0,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":0},"shown":[],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "filling-needs": {"dom":"016683c7eba26067c288b4e3aaf06e38c77229aa347ada4e79d5796607b997f3","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stopped": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-idle": {"dom":"11e182577f53146a0e77f7540b9bca7e8e277426b7540e60849e2c6ca12fc019","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"Need help","stuckSince":10000,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":true,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-running": {"dom":"27a17689e421618f9b52d03e5c3107d79dea67a6a263caf565fcdf6f5db03258","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-input": {"dom":"8fb793926e1c54d3e796f185f3d0dad92d6bea3981f2f46a8045ecb8e6a4c5e3","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-unchanged": {"dom":"11e182577f53146a0e77f7540b9bca7e8e277426b7540e60849e2c6ca12fc019","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"Same","stuckSince":1,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":true,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-cleared": {"dom":"11e182577f53146a0e77f7540b9bca7e8e277426b7540e60849e2c6ca12fc019","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stuck-new-step": {"dom":"11e182577f53146a0e77f7540b9bca7e8e277426b7540e60849e2c6ca12fc019","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"Same","stuckSince":1,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "needs-working": {"dom":"009cd0b75d4de947c62b13f776653a0bb43d967fb9118dc2ce6c8692997c5e80","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["send",{"type":"applyVerdict","verdict":"your-turn"}],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "stopped-working": {"dom":"4ad6c3e075850180e924cecfacff6c4849b32bad33d3e84493bc86bbb22d8260","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "mark-start": {"dom":"c0ab0d18e683e6ed85fa4770eabff5f35736ad76e8026c0b05de0a79f6df07d7","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Apply button detected. Redirecting…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "mark-unchanged": {"dom":"2fda545bf8eedfdf90812d20c44c49aa5b1126970ccede4c3a2a28f7a171696c","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Reading this page…","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "mark-ended-worker": {"dom":"97febb4aa59c7a2c8fd470b819f2b054e42111e37e1e3c8f92e5106c406a3dcb","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["overlay",false],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "mark-ended-fill": {"dom":"1095336190b8aabb70f5d39018a4b8a31f89e60dc94f4204c5a316a21fce28b1","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "mark-ended-idle": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "rows-special": {"dom":"2d8ebd05960fd691bae35f3d4cfe22b38446e04b49692dfe6e9083345bc41866","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":true},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "rows-ai": {"dom":"9be8553bf8120977406bea3f032ccff9f23d7de3b5ba7353ad8e620ee178994c","connected":true,"result":{"left":3,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "one-left": {"dom":"0a5398d5818d234fe3acdc5a700cf92e3fb433a0a708dc88af585b2ca59f5e15","connected":true,"result":{"left":1,"total":3,"busy":false,"over":true,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":1},"shown":["c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":true},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "rows-limit": {"dom":"f334aa70b16775443f14dcf607fbb803ba4d23d98ecf291b3ff64256fe4c683f","connected":true,"result":{"left":33,"total":33,"busy":false,"over":true,"account":false,"list":["a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a"]},"state":{"counts":{"total":33,"left":33},"shown":["a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":true},"events":[["written",["a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "connected": {"dom":"dc507708728a32b9f068c27211d3a94c4cca8327f6a510279524a70735f3c217","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "connected-session": {"dom":"5ecaed0c8db477aeaa0bc2d5053702529a5422bd033268b1b5d154121e158d1f","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "worker": {"dom":"7090da3b9493550d9588510262b65daf9c8011720535a65ecc1440d3fb98d937","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "offline": {"dom":"bc4ab1b2391b74c69640057b96df426072bd4b81d145a7414d23f878ae9122ee","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "offline-default": {"dom":"b9c36dc98ec95dfd199d3b5a0e12e7d522aa8b41af6042e46b9a3b2421c648d3","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "build": {"dom":"995cbae73896b911f15a3376ca8b5e192b9f82ca15e307975773687f2104b603","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "build-current": {"dom":"6bd44fabf96ec433a1600de8d7bdb177d92575b565a65f3c7ee904a57e866f5b","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "build-unknown": {"dom":"2ae45b8ca5363083f5e5421d8d464fcb7350efcbb2a41d08ad1be78b0d1a2784","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "build-label": {"dom":"1009fda6064d1bedc6d9244e7c03545b531b8c3ba2bc65124afc3d3797e688c9","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "claude-options": {"dom":"5ecaed0c8db477aeaa0bc2d5053702529a5422bd033268b1b5d154121e158d1f","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"Help","stuckSince":10000,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":true,"stuck":true,"always":true,"auto":true,"consent":true,"takeover":false,"report":false}]]},
  "tailor": {"dom":"5ecaed0c8db477aeaa0bc2d5053702529a5422bd033268b1b5d154121e158d1f","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-unset": {"dom":"29f593daa5d7a82ff833cfb9c999fab84c6d219484be18155b97825be699278e","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-unset": {"dom":"29f593daa5d7a82ff833cfb9c999fab84c6d219484be18155b97825be699278e","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-reading": {"dom":"29f593daa5d7a82ff833cfb9c999fab84c6d219484be18155b97825be699278e","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-reading": {"dom":"e25f90a40bc0f62160d341144f038221685b524b95250429819c5df283113bac","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Reading this page…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-other": {"dom":"6dcbd36b5c1ff638f857ecd3cbd46b390dcfead34a08e348e56e51a6442c0da2","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-other": {"dom":"6dcbd36b5c1ff638f857ecd3cbd46b390dcfead34a08e348e56e51a6442c0da2","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-posting": {"dom":"7c466ab1deb0767088730db2bbbd33908ec37a60cf8d7951d3a61bc3dc1865e1","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-posting": {"dom":"6fac7ccd751ed822debddf7f3435c172d7d572a5252ced86d52a2ea671e90ea0","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Apply button detected. Redirecting…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-opening": {"dom":"7c466ab1deb0767088730db2bbbd33908ec37a60cf8d7951d3a61bc3dc1865e1","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-opening": {"dom":"6fac7ccd751ed822debddf7f3435c172d7d572a5252ced86d52a2ea671e90ea0","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Apply button detected. Redirecting…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-signing-in": {"dom":"87a17ca7a22628bb6e3ef2770e96cdbcc1a70049c402ae44f3ab82292fa354c0","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-signing-in": {"dom":"895d5f2c63ac3ac58675ed610786ee7dbb46ad60e7f7e771db496e7b3a016f88","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Logging in…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-signing-up": {"dom":"daae088836936be71c69a7e9318cd17e078ede2f72f481cf05fa708da63199b5","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-signing-up": {"dom":"fdab076aa7bd50127d22ad3fb78c1696998b0a78c9e45039802ccd021167cd67","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Creating your account…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-account": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-account": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-sign-up": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-sign-up": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "page-unknown": {"dom":"7c466ab1deb0767088730db2bbbd33908ec37a60cf8d7951d3a61bc3dc1865e1","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "working-unknown": {"dom":"7c466ab1deb0767088730db2bbbd33908ec37a60cf8d7951d3a61bc3dc1865e1","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-missing": {"dom":"615157da5b7f581075c7cf45490bf28f86ca09d02573f58e02b9c7d2f0aebb19","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-draft": {"dom":"48c6af1528ab254468d7cb1c99aab158aff747e6f7627483d9239c70eced97cb","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-invalid": {"dom":"47d9e3c6a3a5fb283064eedf643679e9e8d7267c3a064d2d84cbdc8db768222b","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-unknown": {"dom":"65e14a524ef5286cf0f3de0eb625095f8c75be48066972c785c3cd9392fa22a7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-ready": {"dom":"a67f9d83b52e92f7fa5cdd64e8265f8d3e29aa50ef95a29378a1363a023719f7","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-manual": {"dom":"615157da5b7f581075c7cf45490bf28f86ca09d02573f58e02b9c7d2f0aebb19","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-manual-hidden": {"dom":"440f0d98368de82dfcca4773b7cb0beed2c34a01c432bec99f34c507fed42831","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-manual-error": {"dom":"bd24792be887ea468dff0e9c3d47cf48557fae59d48273d8c7acc96a4a584c2d","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-rejected": {"dom":"bd24792be887ea468dff0e9c3d47cf48557fae59d48273d8c7acc96a4a584c2d","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-given": {"dom":"c6cd6d1acf36f4236986a17a168adc2c6f8860d1c1e5f7306ae7f3360b58fa36","connected":true,"result":{"left":2,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":2},"shown":["b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-account": {"dom":"440f0d98368de82dfcca4773b7cb0beed2c34a01c432bec99f34c507fed42831","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":true,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  "letter-moved": {"dom":"994933896410a945a84d046dd2ef7dac87c6349d0d8a8292adb8f59dbf50ab6e","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
};

// Mount the actual panel with isolated services and expose its existing closure for deterministic state selection.
async function panel(options = {}) {
  const window = openPage(JSDOM, '<form><input id="a"><input id="b"><input id="c"></form>');
  const {document} = window, events = [], messages = [], listeners = [];
  const fields = ['a', 'b', 'c'].map(id => ({el: document.getElementById(id), label: id, required: true, filled: false}));
  let now = 10000;
  window.Date.now = () => now;
  window.setInterval = () => 1;
  window.setTimeout = () => 1;
  window.MutationObserver = class { observe() {} };
  window.chrome = {runtime: {id: 'test', getManifest: () => ({version: '0.9.test'}), onMessage: {addListener: fn => listeners.push(fn)},
    sendMessage: async message => { messages.push(plain(message)); events.push(['send', plain(message)]); return message.type === 'panelLocale' ? {locale:'en',messages:catalogs.en,english:catalogs.en} : {ok: true}; }},
  storage: {local: {get: async () => ({}), set: async () => {}}}};
  for (const name of ['Required', 'ReadBack', 'TitleAbove', 'GroupTitle']) window[`__jobadabra${name}`] ||= {};
  window.__jobadabraPanelForm = {KNOCKOUT: /permit/i, AGREE: /agree/i, fields: () => fields,
    isSyntheticCaptcha: () => false, find: () => fields[0], flash: el => events.push(['flash', el.id])};
  window.__jobadabraPanelWritten = {start: () => ({update: list => events.push(['written', list.map(f => f.el.id)]), review: f => events.push(['review', f.el.id])})};
  window.__jobadabraPanelLearn = {start: () => ({reportMisses() {}, showMine() {}})};
  window.__jobadabraOverlay = {on: () => events.push(['overlay', true]), off: () => events.push(['overlay', false])};
  window.__jobadabraClaude = {mount() {}, render: facts => events.push(['claude', plain(facts)])};
  // Load real markup/copy and any drawing helpers through the production classic-script list.
  const mocked = ['panel-form.js', 'panel-learn.js', 'panel-written.js', 'panel-overlay-fx.js', 'panel-overlay.js', 'panel-report.js'];
  for (const file of PANEL_FILES.filter(file => file !== 'review.js' && !mocked.includes(file))) window.eval(read(file));
  const hook = `window.__renderTest = {render, showStep, endStep, stoppedHere, setOpen,
    set: state => { ({moved = false, movedTab = null, open = true, job = null, session = null, connection = null, build = null,
      claudeAsk = {}, filling = false, userMoved = true, cv = null, tipFor = null, coverLetterStatus = null,
      stopped = false, stuckSince = 0, stepAt = 0, lastStuck = '', applyWorking = false,
      markStepWords = '', workerStep = '', filledOnce = false, stepped = false} = state); },
    state: () => ({counts, shown: shown.map(f => f.el.id), lastStuck, stuckSince, markStepWords, tipFor, filledOnce})};`;
  const source = read('review.js').replace('  const soon = ', `${hook}\n  const soon = `).replace('  sync();\n  }', '  }');
  assert.ok(source.includes(hook), 'closure hook must attach before the observer');
  window.eval(source);
  await flush();
  const api = window.__renderTest;
  assert.ok(api);
  // No automatic sync runs: the host is obtained from a first render, then each case starts clean.
  document.documentElement.setAttribute('data-jobadabra-page', 'form');
  api.set({}); api.render();
  const mounted = document.getElementById('jobadabra-review-host');
  events.length = 0; messages.length = 0;
  const root = mounted.shadowRoot;
  // State flags normally drive this card via setOpen; keep it consistent without adding an extra render.
  api.set(options.state || {});
  root.querySelector('.card').hidden = options.state?.open === false;
  if (options.fields) { fields.length = 0; fields.push(...options.fields(document)); }
  for (const [name, value] of Object.entries(options.attrs || {})) {
    if (value === null) document.documentElement.removeAttribute(`data-jobadabra-${name}`);
    else document.documentElement.setAttribute(`data-jobadabra-${name}`, value);
  }
  options.prepare?.({window, document, root, api, fields});
  events.length = 0; messages.length = 0;
  return {window, document, root, host: mounted, api, fields, events, messages, listeners, advance: ms => { now += ms; }, close: () => window.close()};
}

// Serialize every element/attribute/text node, plus the public result and the ordered effects of one draw.
function capture(p, result) {
  const {list, ...rest} = result || {};
  return {dom: createHash('sha256').update(p.host.outerHTML + p.root.innerHTML).digest('hex'),
    connected: p.host.isConnected, result: result === null ? null : {...plain(rest), list: list.map(f => f.el.id)},
    state: plain(p.api.state()), events: plain(p.events)};
}

const baseFields = (document, extra = []) => ['a', 'b', 'c'].map((id, i) => ({el: document.getElementById(id), label: id, required: true, filled: false, ...extra[i]}));
const allFilled = document => baseFields(document, [{filled: true}, {filled: true}, {filled: true}]);
const account = value => ({document}) => { const box = document.getElementById('a'); box.type = 'password'; box.value = value; };
const cases = {
  left: {}, collapsed: {state: {open: false}}, ready: {fields: allFilled},
  empty: {fields: () => []}, optional: {fields: d => baseFields(d, [{required: false}, {required: false}, {required: false}])},
  small: {fields: d => baseFields(d).slice(0, 2)},
  'small-needs': {fields: d => baseFields(d).slice(0, 1), attrs: {needs: '1'}},
  'small-step': {fields: () => [], prepare: p => p.api.showStep('Reading the form…')},
  'small-mark': {fields: () => [], state: {applyWorking: true}, attrs: {page: 'reading'}},
  'password-empty': {prepare: account('')}, 'password-filled': {prepare: account('secret')},
  'password-refill': {prepare: p => { account('secret')(p); p.document.getElementById('a').setAttribute('data-jobadabra-filled', '1'); }},
  'password-pressed': {attrs: {'account-pressed': '1'}, prepare: p => { account('secret')(p); p.document.getElementById('a').setAttribute('data-jobadabra-filled', '1'); }},
  'password-hidden': {prepare: p => { account('')(p); p.document.getElementById('a').hidden = true; }},
  'account-ready': {fields: allFilled, prepare: account('secret')},
  'account-sign-up': {fields: allFilled, attrs: {'account-step': 'sign_up'}, prepare: account('secret')},
  'account-sign-in': {fields: allFilled, attrs: {'account-step': 'sign_in'}, prepare: account('secret')},
  'needs-ready': {fields: allFilled, attrs: {needs: '1'}}, 'needs-words': {attrs: {needs: 'Solve this challenge'}},
  moved: {fields: allFilled, state: {moved: true, movedTab: 4}}, 'moved-invalid-tab': {state: {moved: true, movedTab: '4'}},
  'night-ready': {attrs: {night: '1'}, fields: allFilled}, 'night-company': {attrs: {night: '1'}, state: {job: {company: 'Example'}}},
  'job-applied': {state: {job: {title: 'Engineer', company: 'Example', stage: 'Applied'}}},
  'job-other': {state: {job: {title: 'Engineer', stage: 'Saved'}, session: {company: 'Session Co'}}},
  'session-title': {state: {session: {title: 'Session role', company: 'Session Co'}}},
  'session-running': {state: {session: {live: true, status: 'running'}}},
  'session-note': {state: {session: {live: true, status: 'running', note: 'typing'}}},
  'session-input': {state: {session: {live: true, status: 'input'}}},
  'session-done': {state: {session: {status: 'done'}}}, 'session-form': {state: {session: {kind: 'form', status: 'done'}}},
  'session-inactive': {state: {session: {status: 'input'}}}, filling: {state: {filling: true}},
  'filling-ready': {fields: allFilled, state: {filling: true}}, 'filling-needs': {attrs: {needs: '1'}, state: {filling: true}},
  stopped: {state: {stopped: true}}, 'stuck-idle': {state: {session: {stuck: 'Need help'}}},
  'stuck-running': {state: {session: {stuck: 'Old', live: true, status: 'running'}}},
  'stuck-input': {state: {session: {stuck: 'Old', live: true, status: 'input'}}},
  'stuck-unchanged': {state: {session: {stuck: 'Same'}, lastStuck: 'Same', stuckSince: 1}},
  'stuck-cleared': {state: {session: {}, lastStuck: 'Old', stuckSince: 1}},
  'stuck-new-step': {state: {session: {stuck: 'Same'}, lastStuck: 'Same', stuckSince: 1, stepAt: 5}},
  'needs-working': {attrs: {needs: '1'}, state: {applyWorking: true}, prepare: p => p.api.showStep('Filling…')},
  'stopped-working': {state: {applyWorking: true, stopped: true}, prepare: p => p.api.showStep('Filling…')},
  'mark-start': {attrs: {page: 'posting'}, state: {applyWorking: true, open: false, userMoved: false}},
  'mark-unchanged': {attrs: {page: 'reading'}, state: {applyWorking: true, markStepWords: 'Reading this page…'}},
  'mark-ended-worker': {state: {markStepWords: 'Reading this page…', workerStep: 'Filling…'}},
  'mark-ended-fill': {state: {markStepWords: 'Reading this page…', filling: true}},
  'mark-ended-idle': {state: {markStepWords: 'Reading this page…'}},
  'rows-special': {state: {filledOnce: true}, fields: d => baseFields(d, [
    {label: 'Agree to terms', category: 'legal'}, {label: 'Work permit'}, {label: '', draft: 'outline'}])},
  'rows-ai': {state: {session: {status: 'done'}}, fields: d => baseFields(d, [
    {label: 'Long '.repeat(40), required: false, ai: true}, {label: 'Written', required: false, draft: 'answer'}, {label: 'Changed', required: false, changed: true, category: 'knockout'}])},
  'one-left': {fields: d => baseFields(d, [{filled: true}, {filled: true}]), state: {filledOnce: true}},
  'rows-limit': {fields: d => Array.from({length: 33}, (_, i) => ({el: d.getElementById('a'), label: `Field ${i}`, required: true, filled: false, category: i === 32 ? 'knockout' : ''})), state: {filledOnce: true}},
  connected: {state: {connection: {connected: true, app: true}}},
  'connected-session': {state: {connection: {connected: true, app: true}, session: {id: 's'}}},
  worker: {state: {connection: {connected: true, app: false}}}, offline: {state: {connection: {connected: false, why: 'App closed'}}},
  'offline-default': {state: {connection: {connected: false}}},
  build: {state: {build: {behind: 2, label: 'beta'}}}, 'build-current': {state: {build: {behind: 0, label: 'current'}}},
  'build-unknown': {state: {build: {label: 'unknown'}}}, 'build-label': {state: {build: {behind: -1, reloadLabel: 'Reload now'}}},
  'claude-options': {state: {connection: {connected: true, app: true}, claudeAsk: {help: true, always: true, auto: true, consent: true, takeover: false}, session: {stuck: 'Help'}}},
  tailor: {state: {connection: {connected: true, app: true}, session: {}, cv: {tailored: false}}},
};
for (const page of ['', 'reading', 'other', 'posting', 'opening', 'signing-in', 'signing-up', 'account', 'sign-up', 'unknown']) {
  cases[`page-${page || 'unset'}`] = {attrs: {page: page || null}};
  cases[`working-${page || 'unset'}`] = {attrs: {page: page || null}, state: {applyWorking: true}};
}
for (const state of ['missing', 'draft', 'invalid', 'unknown', 'ready']) {
  cases[`letter-${state}`] = {state: {coverLetterStatus: {state, ready: state === 'ready', reason: 'Status reason'}},
    prepare: p => p.document.getElementById('a').setAttribute('data-jobadabra-letter', '1')};
}
for (const kind of ['manual', 'manual-hidden', 'manual-error', 'rejected', 'given', 'account', 'moved']) {
  cases[`letter-${kind}`] = {state: {moved: kind === 'moved', coverLetterStatus: {state: 'missing', ready: false}},
    prepare: p => { const el = p.document.getElementById('a');
      if (kind.startsWith('manual')) { el.setAttribute('data-jobadabra-letter-manual', '1'); if (kind === 'manual-error') el.setAttribute('data-jobadabra-letter-error', '1'); if (kind === 'manual-hidden') el.style.visibility = 'hidden'; }
      else { el.setAttribute('data-jobadabra-letter', '1'); if (kind === 'rejected') el.setAttribute('data-jobadabra-letter-error', '1'); }
      if (kind === 'account') account('secret')(p);
      if (kind === 'given') p.fields[0].filled = true;
    }};
}

test('every render state keeps the complete serialized DOM, returned facts and effect order', {skip: !JSDOM}, async () => {
  const actual = {};
  for (const [name, options] of Object.entries(cases)) {
    const p = await panel(options);
    try { actual[name] = capture(p, p.api.render()); } finally { p.close(); }
  }
  assert.deepEqual(actual, EXPECTED);
});

// Why (14 Nov 2026; Apply QA N03): an empty answer Claude wrote still blocks Ready. The pill, list and app report
// count it and the progress breakdown names it. The labeled required-only bar can be full.
test('optional drafted answers still block readiness when the required-field bar is full', {skip: !JSDOM}, async () => {
  const p = await panel({state: {session: {status: 'done'}}, fields: d => baseFields(d, [{filled: true}, {required: false, ai: true, filled: false}, {filled: true}])});
  try {
    const result = p.api.render();
    assert.deepEqual([result.left, result.total], [1, 3], "the app's report keeps what it read before (state.left/total)");
    assert.equal(p.root.querySelector('.ring span').textContent, '1', 'the pill shows one left, as Ready does');
    assert.equal(p.root.querySelector('.progress-line b').textContent, '2 of 2');
    assert.equal(p.root.querySelector('.progress-line span').textContent, 'required fields filled');
    assert.equal(p.root.querySelector('.bar i').style.width, '100%');
    assert.equal(p.root.querySelector('.progress-breakdown').textContent, 'Other answers left: 1');
    assert.equal(p.root.querySelector('.left').hidden, false, 'the Remaining list shows the answer that blocks Ready');
  } finally { p.close(); }
});

test('rendered controls keep their targets, propagation, busy labels and messages', {skip: !JSDOM}, async () => {
  const p = await panel({state: {filledOnce: true, session: {id: 's1'}, movedTab: 8, build: {behind: 1}},
    fields: d => baseFields(d, [{draft: 'outline'}])});
  try {
    p.api.render(); p.events.length = 0;
    const row = p.root.querySelector('.item');
    row.click();
    row.querySelector('.tag:not(.warn)').click();
    assert.deepEqual(plain(p.events), [['flash', 'a'], ['flash', 'a'], ['review', 'a']], 'review stops propagation to the row');
    const reload = p.root.querySelector('.reload'); reload.click();
    assert.equal(reload.disabled, true); assert.equal(reload.textContent, 'Reloading…');
    assert.deepEqual(p.messages.at(-1), {type: 'panelReload'});
    p.root.querySelector('.open-app').click();
    assert.equal(p.root.querySelector('.open-app').textContent, 'Opening…');
    await flush();
    assert.deepEqual(p.messages.at(-1), {type: 'panelOpenApp', session: 's1'});
    p.api.set({moved: true, movedTab: 8}); p.api.render(); p.root.querySelector('.go-there').click();
    assert.deepEqual(p.messages.at(-1), {type: 'panelGoTab', tab: 8});
  } finally { p.close(); }
});

test('letter actions open setup or focus the rejected control; password requests remain throttled', {skip: !JSDOM}, async () => {
  const p = await panel({state: {coverLetterStatus: {state: 'missing', ready: false}}, prepare: q => {
    q.document.getElementById('a').setAttribute('data-jobadabra-letter', '1'); account('')(q);
  }});
  try {
    p.api.render(); p.api.render();
    assert.equal(p.messages.filter(m => m.type === 'sitePassword').length, 1);
    p.advance(2001); p.api.render();
    assert.equal(p.messages.filter(m => m.type === 'sitePassword').length, 2);
    const action = p.root.querySelector('.letter-action'); action.click();
    assert.equal(action.textContent, 'Opening…'); assert.equal(action.disabled, true);
    await flush();
    assert.equal(action.disabled, false); assert.equal(action.textContent, 'Create in Profile');
    assert.deepEqual(p.messages.at(-1), {type: 'panelOpenApp', session: 'setup:cover-letter'});
    p.document.getElementById('a').setAttribute('data-jobadabra-letter-error', '1');
    p.api.render(); p.events.length = 0; action.click();
    assert.deepEqual(plain(p.events), [['flash', 'a']]);
  } finally { p.close(); }
});

test('mark transitions, minimization and stopped/done states keep the same DOM across redraws', {skip: !JSDOM}, async () => {
  const p = await panel({state: {applyWorking: true, userMoved: false, open: false}, attrs: {page: 'reading'}});
  try {
    const actual = [];
    for (const mark of ['reading', 'posting', 'form']) { p.document.documentElement.setAttribute('data-jobadabra-page', mark); p.events.length = 0; actual.push(capture(p, p.api.render())); }
    p.root.querySelector('.min').click(); p.events.length = 0; actual.push(capture(p, p.api.render()));
    p.api.stoppedHere(); p.events.length = 0; actual.push(capture(p, p.api.render()));
    p.api.endStep(); p.events.length = 0; actual.push(capture(p, p.api.render()));
    assert.deepEqual(actual, TRANSITIONS);
  } finally { p.close(); }
});
const TRANSITIONS = [
  {"dom":"e7a00cb08d0b6a3d7d1d61a4253a099940ce03caddc33a269f43dd2f5af88e83","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Reading this page…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  {"dom":"32278af64ea53e42e54db21fe98d9906bcb9cd88ba0a6c970f381604356e0ed8","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"Apply button detected. Redirecting…","tipFor":null,"filledOnce":false},"events":[["overlay",true],["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  {"dom":"39491a1d2807779d7e31d72aa0e43914c224f0ab48eb270a466bbda221a72451","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  {"dom":"0b346de2e46f8c0b1a908062a9c8c46787b37d5beb133029d820aef24e5e574d","connected":true,"result":{"left":3,"total":3,"busy":true,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]]]},
  {"dom":"617619f9940ccb95e3bbbdfe7582eeff3d986f51177b6b9c5b900532f452dfd2","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
  {"dom":"617619f9940ccb95e3bbbdfe7582eeff3d986f51177b6b9c5b900532f452dfd2","connected":true,"result":{"left":3,"total":3,"busy":false,"over":false,"account":false,"list":["a","b","c"]},"state":{"counts":{"total":3,"left":3},"shown":["a","b","c"],"lastStuck":"","stuckSince":0,"markStepWords":"","tipFor":null,"filledOnce":false},"events":[["written",["a","b","c"]],["claude",{"on":false,"stuck":false,"always":false,"auto":false,"consent":false,"takeover":true,"report":false}]]},
];

// Why (13 Nov 2026, owner, LinkedIn Easy Apply 4a: "Two PRs (Recommended)", the panel says it is on a step, not "Ready to submit", before the step whose button sends): the panel's count of
// filled boxes cannot tell one step of a multi-step form from the last; the form judge's step (extension/form-ready.js marks data-jobadabra-form-step) words it.
test('a filled middle step reads Ready to continue, the last step Ready to submit', {skip: !JSDOM}, async () => {
  const p = await panel({state: {open: false}});
  try {
    for (const field of p.fields) field.filled = true;
    const words = () => { p.api.render(); return [p.root.querySelector('.pill b').textContent, p.root.querySelector('.pill small').textContent]; };
    assert.deepEqual(words(), ['Ready to submit', 'Review, then submit'], 'no word from the judge: the count says it as before');
    p.document.documentElement.setAttribute('data-jobadabra-form-step', 'middle');
    assert.deepEqual(words(), ['Ready to continue', 'Review, then continue'], 'a step a later step follows never says submit');
    p.document.documentElement.setAttribute('data-jobadabra-form-step', 'final');
    assert.deepEqual(words(), ['Ready to submit', 'Review, then submit'], 'the step that sends');
  } finally { p.close(); }
});
