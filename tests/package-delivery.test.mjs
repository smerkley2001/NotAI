import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {syncDeliveries} from '../lib/printful-orders.js';

test('only an authenticated matching shipment with a delivery scan confirms delivery',async()=>{
  const id=randomUUID(),calls=[];
  const remote={id:9,store:11,external_id:id.replaceAll('-',''),shipments:[{id:13,tracking_number:'TEST',shipped_at:1700000000}]};
  const good={id:13,tracking_number:'TEST',order_id:9,order_external_id:remote.external_id,
    shipment_status:'shipped',delivery_status:'delivered',delivered_at:'2026-01-01T12:00:00Z'};
  const store={rpc(name,args){calls.push([name,args]);return {data:'delivered'};}};
  const provider={storeId:'11',call:async(method,path)=>{
    assert.equal(method,'GET');assert.equal(path,'/v2/orders/9/shipments?limit=100');
    return [{id:14},{order_external_id:'other'},{order_id:18},{tracking_number:'DIFFERENT'},
      {shipment_status:'canceled'},{delivery_status:'unknown'},{delivered_at:null},
      {delivered_at:'2021-01-01'},{delivered_at:'2999-01-01'},{}].map(p=>({...good,...p}));
  }};
  await assert.rejects(syncDeliveries(store,provider,id,{...remote,store:12}));
  await syncDeliveries(store,provider,id,remote);
  assert.deepEqual(calls,[['confirm_package_delivery',{p_order:id,p_shipment:null,p_owner:null,
    p_provider_key:'printful:9:13',p_delivered_at:'2026-01-01T12:00:00.000Z',p_tracking:'TEST'}]]);
});
