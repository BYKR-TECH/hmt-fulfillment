import test from 'node:test';
import assert from 'node:assert/strict';
import { isDealerSameOrigin } from '../lib/dropship/origin.js';
const request=(origin,host,url='http://localhost:3000/api/dealer/orders')=>new Request(url,{headers:{...(origin?{origin}:{}),host}});
test('accepts public browser origin behind internal Next bind address',()=>{
 for(const host of ['ops.holdmythrottle.com','dropship.holdmythrottle.com']) assert.equal(isDealerSameOrigin(request('https://'+host,host)),true);
});
test('rejects absent, cross-origin, untrusted host and insecure public origins',()=>{
 for(const [origin,host] of [[null,'ops.holdmythrottle.com'],['https://evil.example','ops.holdmythrottle.com'],['https://dropship.holdmythrottle.com','ops.holdmythrottle.com'],['http://ops.holdmythrottle.com','ops.holdmythrottle.com'],['https://evil.example','evil.example']]) assert.equal(isDealerSameOrigin(request(origin,host)),false);
});
test('permits same-origin loopback development',()=>assert.equal(isDealerSameOrigin(request('http://127.0.0.1:3001','127.0.0.1:3001')),true));
